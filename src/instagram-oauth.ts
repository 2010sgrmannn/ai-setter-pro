import axios from "axios";
import crypto from "crypto";
import { config } from "./config";
import { logger } from "./logger";
import { readJson, writeJson, listJson } from "./store";
import { supabase } from "./supabase";

// ── "Login with Instagram" — Meta's Instagram Business Login OAuth ──
// One Meta app (META_APP_ID / META_APP_SECRET) serves the whole platform.
// Each client clicks Connect, logs into Instagram, approves — we exchange the
// code for a long-lived token, subscribe the account to message webhooks, and
// persist the connection in Supabase (file store as fallback) so it survives
// deploys. Tokens auto-refresh before their 60-day expiry.

const IG_AUTH_URL = "https://www.instagram.com/oauth/authorize";
const IG_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const IG_GRAPH = "https://graph.instagram.com";
const SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
].join(",");

const APP_ID = process.env.META_APP_ID || process.env.INSTAGRAM_APP_ID || "";
const APP_SECRET = process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || "";

export function oauthConfigured(): boolean {
  return !!(APP_ID && APP_SECRET);
}

function redirectUri(): string {
  return `${config.baseUrl}/instagram/callback`;
}

// ── Signed state so the callback can't be forged onto another client ──

function sign(clientId: string): string {
  return crypto.createHmac("sha256", APP_SECRET).update(clientId).digest("hex").slice(0, 24);
}

export function buildAuthUrl(clientId: string): string {
  const state = `${clientId}.${sign(clientId)}`;
  const params = new URLSearchParams({
    client_id: APP_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES,
    state,
  });
  return `${IG_AUTH_URL}?${params.toString()}`;
}

export function verifyState(state: string): string | null {
  const [clientId, sig] = (state || "").split(".");
  if (!clientId || !sig) return null;
  try {
    if (crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(clientId)))) return clientId;
  } catch { /* length mismatch */ }
  return null;
}

// ── Connection store ──

export interface IgConnection {
  clientId: string;
  accountId: string;
  username: string;
  accessToken: string;
  obtainedAt: string;
  expiresAt: string;
}

const connections = new Map<string, IgConnection>();

export function getConnection(clientId: string): IgConnection | null {
  return connections.get(clientId) || readJson<IgConnection | null>(["ig-connections", clientId], null);
}

async function saveConnection(conn: IgConnection): Promise<void> {
  connections.set(conn.clientId, conn);
  writeJson(["ig-connections", conn.clientId], conn);
  if (supabase) {
    try {
      await supabase.from("ig_connections").upsert({
        client_id: conn.clientId,
        account_id: conn.accountId,
        username: conn.username,
        access_token: conn.accessToken,
        obtained_at: conn.obtainedAt,
        expires_at: conn.expiresAt,
        updated_at: new Date().toISOString(),
      }, { onConflict: "client_id" });
    } catch (err: any) {
      logger.warn("IG connection Supabase mirror failed — run supabase-instagram-migration.sql", { error: err.message });
    }
  }
}

// Pull durable connections from Supabase at boot (survives redeploys)
export async function loadConnections(): Promise<string[]> {
  const loaded: string[] = [];
  if (supabase) {
    try {
      const { data } = await supabase.from("ig_connections").select("*");
      for (const row of data || []) {
        const conn: IgConnection = {
          clientId: row.client_id,
          accountId: row.account_id,
          username: row.username,
          accessToken: row.access_token,
          obtainedAt: row.obtained_at,
          expiresAt: row.expires_at,
        };
        connections.set(conn.clientId, conn);
        writeJson(["ig-connections", conn.clientId], conn);
        loaded.push(conn.clientId);
      }
    } catch { /* table missing — file fallback below */ }
  }
  for (const clientId of listJson(["ig-connections"])) {
    if (!connections.has(clientId)) {
      const conn = readJson<IgConnection | null>(["ig-connections", clientId], null);
      if (conn) { connections.set(clientId, conn); loaded.push(clientId); }
    }
  }
  if (loaded.length) logger.info("Instagram connections loaded", { clients: loaded });
  return loaded;
}

// ── The OAuth dance ──

export async function completeOAuth(clientId: string, code: string): Promise<IgConnection> {
  // 1. code → short-lived token
  const form = new URLSearchParams({
    client_id: APP_ID,
    client_secret: APP_SECRET,
    grant_type: "authorization_code",
    redirect_uri: redirectUri(),
    code,
  });
  const shortRes = await axios.post(IG_TOKEN_URL, form, { timeout: 20000 });
  const shortToken = shortRes.data.access_token;

  // 2. short-lived → long-lived (60 days)
  const longRes = await axios.get(`${IG_GRAPH}/access_token`, {
    params: { grant_type: "ig_exchange_token", client_secret: APP_SECRET, access_token: shortToken },
    timeout: 20000,
  });
  const accessToken = longRes.data.access_token;
  const expiresIn = Number(longRes.data.expires_in) || 60 * 24 * 3600;

  // 3. who connected?
  const me = await axios.get(`${IG_GRAPH}/v21.0/me`, {
    params: { fields: "user_id,username", access_token: accessToken },
    timeout: 20000,
  });
  const accountId = String(me.data.user_id || me.data.id);
  const username = me.data.username || "";

  // 4. subscribe the account to message + comment webhooks
  try {
    await axios.post(`${IG_GRAPH}/v21.0/me/subscribed_apps`, null, {
      params: { subscribed_fields: "messages,comments", access_token: accessToken },
      timeout: 20000,
    });
  } catch (err: any) {
    logger.warn("Webhook subscription failed (check app webhook config)", { clientId, error: err.response?.data?.error?.message || err.message });
  }

  const conn: IgConnection = {
    clientId,
    accountId,
    username,
    accessToken,
    obtainedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
  await saveConnection(conn);
  logger.info("Instagram connected via OAuth", { clientId, username, accountId });
  return conn;
}

// ── Auto-refresh: long-lived tokens last 60 days; refresh after 45 ──

export async function refreshConnections(): Promise<void> {
  for (const conn of connections.values()) {
    const ageDays = (Date.now() - new Date(conn.obtainedAt).getTime()) / 86400e3;
    if (ageDays < 45) continue;
    try {
      const res = await axios.get(`${IG_GRAPH}/refresh_access_token`, {
        params: { grant_type: "ig_refresh_token", access_token: conn.accessToken },
        timeout: 20000,
      });
      const expiresIn = Number(res.data.expires_in) || 60 * 24 * 3600;
      await saveConnection({
        ...conn,
        accessToken: res.data.access_token,
        obtainedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      });
      logger.info("Instagram token refreshed", { clientId: conn.clientId, username: conn.username });
    } catch (err: any) {
      logger.error("Instagram token refresh failed — reconnect from the dashboard", {
        clientId: conn.clientId,
        error: err.response?.data?.error?.message || err.message,
      });
    }
  }
}
