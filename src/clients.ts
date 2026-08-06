import fs from "fs";
import path from "path";
import { ClientConfig } from "./types";
import { logger } from "./logger";
import { getConnection } from "./instagram-oauth";

const CLIENTS_DIR = path.resolve(__dirname, "..", "clients");
const clientCache = new Map<string, ClientConfig>();
const igAccountIndex = new Map<string, string>(); // igAccountId → clientId

export function loadClient(clientId: string): ClientConfig | null {
  if (clientCache.has(clientId)) {
    return clientCache.get(clientId)!;
  }

  const filePath = path.join(CLIENTS_DIR, `${clientId}.json`);
  if (!fs.existsSync(filePath)) {
    logger.error("Client config not found", { clientId, filePath });
    return null;
  }

  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const client = JSON.parse(raw) as ClientConfig;
    // "Login with Instagram" connections ALWAYS override manual tokens in the
    // JSON — the OAuth token is long-lived and auto-refreshed, the pasted one
    // goes stale, and the connected account may differ from the JSON's.
    const conn = getConnection(clientId);
    if (conn) {
      client.instagram = { accountId: conn.accountId, accessToken: conn.accessToken };
    }
    clientCache.set(clientId, client);
    // Index by Instagram account ID for webhook lookups
    if (client.instagram?.accountId) {
      igAccountIndex.set(client.instagram.accountId, clientId);
      logger.info("Indexed IG account", { clientId, igAccountId: client.instagram.accountId });
    }
    logger.info("Client loaded", { clientId, name: client.name });
    return client;
  } catch (err) {
    logger.error("Failed to parse client config", { clientId, error: (err as Error).message });
    return null;
  }
}

// Find client by Instagram account ID (used by Meta webhook)
export function findClientByIgAccount(igAccountId: string): ClientConfig | null {
  // Check index first
  const clientId = igAccountIndex.get(igAccountId);
  if (clientId) return loadClient(clientId);

  // Debug: log what's in the index vs what we're looking for
  const indexEntries = Array.from(igAccountIndex.entries());
  logger.info("IG account lookup miss", {
    lookingFor: igAccountId,
    lookingForLength: igAccountId.length,
    indexContents: indexEntries.map(([k, v]) => ({ id: k, idLength: k.length, client: v })),
  });

  // Scan all clients if not indexed yet
  for (const id of listClients()) {
    const client = loadClient(id);
    if (client && client.instagram?.accountId === igAccountId) {
      return client;
    }
  }
  return null;
}

export function reloadClient(clientId: string): ClientConfig | null {
  clientCache.delete(clientId);
  return loadClient(clientId);
}

export function listClients(): string[] {
  if (!fs.existsSync(CLIENTS_DIR)) return [];
  return fs
    .readdirSync(CLIENTS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""));
}

// Load all clients on startup
export function loadAllClients(): void {
  for (const id of listClients()) {
    loadClient(id);
  }
  logger.info("All clients loaded", { count: clientCache.size });
}
