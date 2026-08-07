import express from "express";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { loadClient, reloadClient, listClients, findClientByIgAccount, loadAllClients } from "./clients";
import { handleMessage, clearHistory, conversationHasHistory, generateHaikuAck, saveHistory, loadHistory } from "./conversation";
import { getConvoMeta, updateConvoMeta, addTags, removeTags } from "./convo-meta";
import { applyAutoTag, tagBlocksAI, getTagRules, setTagRules, listByTag } from "./tags";
import { getAssignment, setAiPercentage, getDistributionStats } from "./distribution";
import { createExperiment, stopExperiment, getExperimentStats } from "./experiments";
import { assessEscalation, escalateConversation, resolveEscalation, listEscalations, generateSuggestedReply } from "./escalation";
import { isAway, startAway, endAway, getAwaySession, recordAwayActivity } from "./away";
import { generateVoiceNote, sendVoiceNote, AMBIENCE_PRESETS } from "./voice-note";
import { createTrackedLink, recordClick, getLinksBoard, getNudgeCandidates, markNudged } from "./links";
import { summarizeConversation, suggestReplies, analyzeVoiceProfile, getVoiceProfile, extractContactInfo } from "./copilot";
import { getFollowUpBoard, sendFollowUpNow, setAutoFollowUp, isAutoFollowUpEnabled, scheduleCustomFollowUp } from "./follow-up";
import { sendInstagramImage, sendPrivateReply } from "./instagram";
import { readJson, writeJson } from "./store";
import { oauthConfigured, buildAuthUrl, verifyState, completeOAuth, getConnection, loadConnections, refreshConnections } from "./instagram-oauth";
import { translateBatch, translatePreview, voiceFitTranslate, Direction } from "./translate";
import { isObserveMode, setObserveMode } from "./observe";
import { deriveStage, advanceStage } from "./stage";
import { transcribeVoiceNote } from "./stt";
import { generateSpeech, cleanupAudio } from "./elevenlabs";
import { sendInstagramText, sendInstagramAudio, sendTypingOn, sleep, fetchIgProfile } from "./instagram";
import { instantFilter, classifyWithHaiku } from "./filter";
import { routeLead } from "./scoring";
import { RateLimiter } from "./rate-limiter";
import { detectPhase, calculateDelay, shouldUseVoiceForPhase } from "./phase";
import { WebhookPayload } from "./types";
import { detectAndScheduleFollowUps, processDueFollowUps } from "./follow-up";
import { analyzeConversations, getResearchReport, loadLearnings } from "./researcher";
import { supabase, logMessageToSupabase } from "./supabase";

const rateLimiter = new RateLimiter();

const app = express();
app.use(express.json());

// Serve generated audio files
app.use("/audio", express.static(path.resolve(__dirname, "..", "audio")));

// ── Dashboard ──
app.use("/dashboard", express.static(path.resolve(__dirname, "..", "public", "dashboard")));

// Optional shared-secret gate for admin/dashboard APIs.
// Off by default (backwards compatible). Set DASHBOARD_KEY on Railway to arm it;
// the dashboard UI asks for the key once and stores it locally.
const DASHBOARD_KEY = process.env.DASHBOARD_KEY || "";
function requireDashboardKey(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (!DASHBOARD_KEY) { next(); return; }
  const provided = req.header("x-dashboard-key") || (typeof req.query.key === "string" ? req.query.key : "");
  if (provided === DASHBOARD_KEY) { next(); return; }
  res.status(401).json({ error: "dashboard key required" });
}
app.use([
  "/conversations", "/escalations", "/suggest", "/suggestions", "/away", "/experiments",
  "/distribution", "/tags", "/tag-rules", "/pause", "/resume", "/deploy-ai",
  "/reset", "/reload", "/research", "/clients", "/send", "/voice", "/voice-profile",
  "/summary", "/timeline", "/notes", "/comment-triggers", "/follow-ups", "/links",
  "/rate", "/revenue", "/connect", "/instagram/status", "/translate", "/compose-preview",
  "/observe",
], requireDashboardKey);

// ── Live translation for human setters (RU-speaking setter, EN leads) ──

app.post("/translate/:clientId", async (req, res) => {
  const texts = Array.isArray(req.body?.texts) ? req.body.texts.slice(0, 60).map((t: any) => String(t || "")) : [];
  const direction: Direction = req.body?.direction === "ru2en" ? "ru2en" : "en2ru";
  if (!texts.length) { res.json({ translations: [] }); return; }
  try {
    res.json({ translations: await translateBatch(texts, direction) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/compose-preview/:clientId", async (req, res) => {
  const text = (req.body?.text || "").trim();
  if (!text) { res.json({ english: "" }); return; }
  try {
    res.json({ english: await translatePreview(text) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── "Login with Instagram" — one click, no token copy-pasting ──

app.get("/instagram/status/:clientId", (req, res) => {
  const conn = getConnection(req.params.clientId);
  const client = loadClient(req.params.clientId);
  res.json({
    configured: oauthConfigured(),
    connected: !!(conn || client?.instagram?.accessToken),
    method: conn ? "oauth" : client?.instagram?.accessToken ? "manual_token" : null,
    username: conn?.username || null,
    accountId: conn?.accountId || client?.instagram?.accountId || null,
    expiresAt: conn?.expiresAt || null,
    redirectUri: `${config.baseUrl}/instagram/callback`,
  });
});

app.get("/connect/:clientId", (req, res) => {
  if (!loadClient(req.params.clientId)) { res.status(404).send("Unknown client"); return; }
  if (!oauthConfigured()) {
    res.status(400).send(`<html><body style="font-family:sans-serif;background:#0b0c10;color:#eee;padding:60px;max-width:640px;margin:auto">
      <h2>One-time setup needed</h2>
      <p>Instagram login needs a Meta app. Once, for the whole platform:</p>
      <ol style="line-height:2">
        <li>developers.facebook.com → Create App → add product <b>Instagram &rarr; API setup with Instagram login</b></li>
        <li>In that product's settings, add redirect URI: <code>${config.baseUrl}/instagram/callback</code></li>
        <li>Set webhook callback <code>${config.baseUrl}/webhook</code> with your WEBHOOK_VERIFY_TOKEN, subscribe <b>messages</b> + <b>comments</b></li>
        <li>On Railway, add env vars <b>META_APP_ID</b> and <b>META_APP_SECRET</b> (from App settings → Basic)</li>
      </ol>
      <p>After that every client connects with one click.</p></body></html>`);
    return;
  }
  res.redirect(buildAuthUrl(req.params.clientId));
});

// Meta app housekeeping — deauthorize + data-deletion callbacks the
// business-login settings form requires. Both must 200 with JSON.
app.post("/instagram/deauthorize", express.urlencoded({ extended: true }), (req, res) => {
  logger.info("Instagram deauthorize callback received");
  res.json({ success: true });
});
app.post("/instagram/data-deletion", express.urlencoded({ extended: true }), (_req, res) => {
  res.json({
    url: `${config.baseUrl}/data-deletion`,
    confirmation_code: `del_${Date.now().toString(36)}`,
  });
});

// Meta redirects here — public by necessity, protected by the signed state
app.get("/instagram/callback", async (req, res) => {
  const fail = (msg: string) => res.status(400).send(`<html><body style="font-family:sans-serif;background:#0b0c10;color:#eee;padding:60px;text-align:center"><h2>Connection failed</h2><p>${msg}</p><p><a style="color:#a89cff" href="/dashboard/">Back to dashboard</a></p></body></html>`);
  if (req.query.error) { fail(String(req.query.error_description || req.query.error)); return; }
  const clientId = verifyState(String(req.query.state || ""));
  if (!clientId) { fail("Invalid state — start the connect flow from the dashboard."); return; }
  try {
    const conn = await completeOAuth(clientId, String(req.query.code || ""));
    reloadClient(clientId); // re-merge with the fresh token + reindex webhook lookup
    res.redirect(`/dashboard/#/playbook?connected=${encodeURIComponent(conn.username)}`);
  } catch (err: any) {
    logger.error("Instagram OAuth failed", { clientId, error: err.response?.data ? JSON.stringify(err.response.data) : err.message });
    fail(err.response?.data?.error_message || err.response?.data?.error?.message || err.message);
  }
});

// ── Client list + sanitized config (for the dashboard) ──

function sanitizeClient(client: ReturnType<typeof loadClient> & {}) {
  const { instagram, ...rest } = client;
  return { ...rest, instagram: instagram ? { accountId: instagram.accountId, connected: !!instagram.accessToken } : undefined };
}

app.get("/clients", (_req, res) => {
  const clients = listClients()
    .map((id) => loadClient(id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ id: c.id, name: c.name, brand: c.brand, hasInstagram: !!c.instagram?.accessToken }));
  res.json({ clients });
});

app.get("/clients/:clientId/config", (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) {
    res.status(404).json({ error: "Unknown client" });
    return;
  }
  res.json(sanitizeClient(client));
});

// Health check
app.get("/health", (_req, res) => {
  // baseUrl surfaced so a stale BASE_URL env var (breaks tracked links + audio hosting) is visible
  res.json({ status: "ok", clients: listClients(), baseUrl: config.baseUrl, timestamp: new Date().toISOString() });
});

// ── Legal pages (required for Meta App publishing) ──

const LEGAL_PAGE_STYLE = `
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 24px; line-height: 1.6; color: #222; }
    h1 { border-bottom: 2px solid #eee; padding-bottom: 12px; }
    h2 { margin-top: 32px; color: #333; }
    a { color: #0066cc; }
    .updated { color: #888; font-size: 0.9em; }
  </style>
`;

app.get("/privacy", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Privacy Policy</title>${LEGAL_PAGE_STYLE}</head><body>
    <h1>Privacy Policy</h1>
    <p class="updated">Last updated: ${new Date().toISOString().split("T")[0]}</p>

    <p>This service ("AI Setter Pro") provides automated Instagram Direct Message responses on behalf of businesses, coaches, and creators who use the platform. This policy explains what data we collect, how we use it, and how you can request its deletion.</p>

    <h2>Information We Collect</h2>
    <p>When a person sends a Direct Message to an Instagram business account using this service, we receive and process:</p>
    <ul>
      <li>The Instagram User ID of the sender</li>
      <li>The public display name and profile information available via the Instagram Graph API</li>
      <li>The content of messages sent to the business account</li>
      <li>Timestamps of incoming and outgoing messages</li>
    </ul>

    <h2>How We Use the Information</h2>
    <p>The data is used solely to:</p>
    <ul>
      <li>Generate and deliver automated replies via the Instagram Messaging API</li>
      <li>Maintain conversation context across multiple messages within a single conversation</li>
      <li>Allow the business owner to review prior conversations</li>
      <li>Improve the quality of automated responses through aggregated analysis</li>
    </ul>
    <p>We do not sell, rent, or share message contents with any third party for marketing purposes.</p>

    <h2>Data Storage and Retention</h2>
    <p>Conversation data is stored on secured infrastructure (Railway, Supabase). Messages are retained for as long as the business account remains active on the platform, and may be deleted at any time on request.</p>

    <h2>Third-Party Services</h2>
    <p>This service uses Anthropic's Claude API to generate replies. Message content is transmitted to Anthropic for inference but is not retained by Anthropic for training. The service may also use ElevenLabs for voice generation when enabled.</p>

    <h2>Your Rights</h2>
    <p>You have the right to request access to, correction of, or deletion of any data this service holds about you. See our <a href="/data-deletion">Data Deletion Instructions</a> for the specific process.</p>

    <h2>Contact</h2>
    <p>For privacy questions or data requests, contact: <a href="mailto:joao@lovevault.io">joao@lovevault.io</a></p>
  </body></html>`);
});

app.get("/data-deletion", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Data Deletion Instructions</title>${LEGAL_PAGE_STYLE}</head><body>
    <h1>Data Deletion Instructions</h1>
    <p class="updated">Last updated: ${new Date().toISOString().split("T")[0]}</p>

    <p>If you have sent Direct Messages to an Instagram business account that uses AI Setter Pro and you would like the conversation data associated with your account deleted, please follow these instructions.</p>

    <h2>How to Request Deletion</h2>
    <p>Send an email to <a href="mailto:joao@lovevault.io">joao@lovevault.io</a> from any address, including the following information:</p>
    <ul>
      <li>The Instagram username of the business account you messaged</li>
      <li>Your Instagram username (the sender)</li>
      <li>The subject line: <strong>"Data Deletion Request"</strong></li>
    </ul>

    <h2>What Happens Next</h2>
    <p>Within 30 days of receiving your request, all conversation history associated with your Instagram User ID will be permanently deleted from our database. You will receive a confirmation email once the deletion is complete.</p>

    <h2>Contact</h2>
    <p>Questions: <a href="mailto:joao@lovevault.io">joao@lovevault.io</a></p>
  </body></html>`);
});

app.get("/terms", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Terms of Service</title>${LEGAL_PAGE_STYLE}</head><body>
    <h1>Terms of Service</h1>
    <p class="updated">Last updated: ${new Date().toISOString().split("T")[0]}</p>

    <p>By using or interacting with an Instagram business account that is powered by AI Setter Pro, you agree to the following terms.</p>

    <h2>Service Description</h2>
    <p>AI Setter Pro is an automated messaging service that generates replies to Instagram Direct Messages on behalf of business account owners. Replies are generated by AI and may not always be accurate or appropriate for every situation.</p>

    <h2>Acceptable Use</h2>
    <p>You agree not to use the service to send spam, harassment, illegal content, or to attempt to disrupt the operation of the service.</p>

    <h2>No Warranty</h2>
    <p>The service is provided "as is" without warranty of any kind. The operators are not liable for any damages arising from the use or inability to use the service.</p>

    <h2>Privacy</h2>
    <p>Your use is also governed by our <a href="/privacy">Privacy Policy</a>.</p>

    <h2>Contact</h2>
    <p><a href="mailto:joao@lovevault.io">joao@lovevault.io</a></p>
  </body></html>`);
});

// ── Meta Webhook Verification ──
// When you configure the webhook in Meta Developer, it sends a GET request to verify
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === config.webhookVerifyToken) {
    logger.info("Webhook verified");
    res.status(200).send(challenge);
  } else {
    logger.error("Webhook verification failed", { mode, token });
    res.sendStatus(403);
  }
});

// ── Message debounce — combine rapid-fire messages into one ──

interface MessageContext {
  phaseOverride?: import("./phase").ConversationPhase;
  leadScore?: number;
}

const pendingMessages = new Map<string, { client: ReturnType<typeof loadClient> & {}; texts: string[]; context: MessageContext; timer: ReturnType<typeof setTimeout> }>();
const DEBOUNCE_MS = 20_000; // 20s — wait for slow typers to finish before responding

function queueMessage(client: ReturnType<typeof loadClient> & {}, senderId: string, text: string, context: MessageContext = {}): void {
  const key = `${client.id}:${senderId}`;
  const existing = pendingMessages.get(key);

  if (existing) {
    existing.texts.push(text);
    clearTimeout(existing.timer);
    existing.timer = setTimeout(() => flushMessages(key), DEBOUNCE_MS);
  } else {
    const timer = setTimeout(() => flushMessages(key), DEBOUNCE_MS);
    pendingMessages.set(key, { client, texts: [text], context, timer });
  }
}

function flushMessages(key: string): void {
  const pending = pendingMessages.get(key);
  if (!pending) return;
  pendingMessages.delete(key);

  const senderId = key.split(":").slice(1).join(":");
  const combinedText = pending.texts.join(" ");

  processMessage(pending.client, senderId, combinedText, pending.context).catch((err) => {
    logger.error("Message processing failed", {
      clientId: pending.client.id,
      senderId,
      error: err.message,
    });
  });
}

// ── Pause/Resume conversation (manual takeover) ──

async function pauseConversation(clientId: string, subscriberId: string, pausedBy: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from("conversations")
    .update({ ai_paused: true, paused_at: new Date().toISOString(), paused_by: pausedBy })
    .eq("client_id", clientId)
    .eq("subscriber_id", subscriberId);
}

async function resumeConversation(clientId: string, subscriberId: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from("conversations")
    .update({ ai_paused: false, paused_at: null, paused_by: null })
    .eq("client_id", clientId)
    .eq("subscriber_id", subscriberId);
}

async function isConversationPaused(clientId: string, subscriberId: string): Promise<boolean> {
  if (!supabase) return false;
  // NOTE: use limit(1) + ordering instead of .single() because duplicate
  // conversation rows can exist for the same (client_id, subscriber_id) pair.
  // .single() returns null when multiple rows match, which would incorrectly
  // unpause conversations that the AI explicitly ended.
  const { data } = await supabase
    .from("conversations")
    .select("ai_paused")
    .eq("client_id", clientId)
    .eq("subscriber_id", subscriberId)
    .order("last_message_at", { ascending: false })
    .limit(1);
  return data?.[0]?.ai_paused === true;
}

// ── Meta Webhook — Receives all incoming Instagram DMs ──
app.post("/webhook", async (req, res) => {
  // Always respond 200 immediately — Meta requires this within 5 seconds
  res.sendStatus(200);

  try {
    const body = req.body;

    if (body.object !== "instagram") return;

    for (const entry of body.entry || []) {
      // ── Comment automation: keyword on a post/reel → private-reply DM ──
      for (const change of entry.changes || []) {
        if (change.field !== "comments") continue;
        const value = change.value || {};
        const client = findClientByIgAccount(entry.id);
        if (!client?.instagram?.accessToken) continue;
        if (String(value.from?.id) === String(client.instagram.accountId)) continue; // own comment
        const commentText = (value.text || "").toLowerCase();
        const triggers = readJson<Array<{ keyword: string; reply: string }>>(["settings", client.id, "comment-triggers"], []);
        const hit = triggers.find((t) => t.keyword && commentText.includes(t.keyword.toLowerCase()));
        if (!hit) continue;
        try {
          await sendPrivateReply(client.instagram.accountId, client.instagram.accessToken, value.id, hit.reply);
          if (value.from?.id) {
            updateConvoMeta(client.id, String(value.from.id), { context: `commented "${hit.keyword}" on your post` });
            await logMessageToSupabase(client.id, String(value.from.id), hit.reply, "assistant_manual", value.from?.username);
          }
          logger.info("Comment trigger fired", { clientId: client.id, keyword: hit.keyword, commenter: value.from?.username });
        } catch (err: any) {
          logger.error("Comment trigger send failed", { clientId: client.id, error: err.message });
        }
      }

      for (const event of entry.messaging || []) {
        // Skip non-message events (reads, deliveries)
        if (!event.message) continue;

        const igAccountId = entry.id;
        const senderId = event.sender.id;
        const recipientId = event.recipient?.id || "";
        let messageText = event.message.text || "";

        // Attachments: voice notes get transcribed, images kept with their
        // URL for inline display — nothing silently dropped anymore.
        for (const att of event.message.attachments || []) {
          const url = att.payload?.url || "";
          if (att.type === "audio") {
            const transcript = await transcribeVoiceNote(url);
            messageText = `${messageText} [voice note] ${transcript || "(couldn't transcribe)"}`.trim();
          } else if (att.type === "image") {
            messageText = `${messageText} [image] ${url}`.trim();
          } else if (att.type === "video") {
            messageText = `${messageText} [video] ${url}`.trim();
          } else if (att.type === "share" || att.type === "ig_reel") {
            messageText = `${messageText} [shared post] ${url}`.trim();
          } else if (att.type === "story_mention") {
            messageText = `${messageText} [story mention] ${url}`.trim();
          }
        }

        // Story replies: keep the story media so the thread shows WHAT they replied to
        if (event.message.reply_to?.story?.url) {
          messageText = `[replied to story] ${event.message.reply_to.story.url} ${messageText}`.trim();
        }

        if (!messageText.trim()) continue;

        // Find which client this Instagram account belongs to
        const client = findClientByIgAccount(igAccountId);
        if (!client) {
          logger.error("No client found for IG account", { igAccountId });
          continue;
        }

        // ── Handle echo messages (coach's manual replies from IG) ──
        if (event.message.is_echo) {
          // Only log if conversation already exists (don't create new convos from outgoing DMs)
          if (supabase) {
            const { data: existingConvo } = await supabase
              .from("conversations")
              .select("id")
              .eq("client_id", client.id)
              .eq("subscriber_id", recipientId)
              .limit(1);
            if (existingConvo?.length) {
              logger.info("Coach manual reply logged", { clientId: client.id, recipientId, text: messageText });
              await logMessageToSupabase(client.id, recipientId, messageText, "assistant_manual");
              await pauseConversation(client.id, recipientId, "manual_ig");
            } else {
              logger.info("Coach outgoing DM skipped — no existing conversation", { clientId: client.id, recipientId });
            }
          }
          continue;
        }

        logger.info("DM received", { igAccountId, senderId, text: messageText });

        // Fetch display name from IG
        const profile = await fetchIgProfile(senderId, client.instagram?.accessToken || "");

        // Log the lead's message before any filtering
        const msgCount = await logMessageToSupabase(client.id, senderId, messageText, "user", undefined, profile?.name);

        // Passive funnel tracking — stage advances from raw traffic via the
        // deterministic detector (zero AI cost), even in observe mode.
        try {
          const prevMeta = getConvoMeta(client.id, senderId);
          const pseudoHistory = Array.from({ length: Math.max(msgCount, 1) }, () => ({ role: "user" as const, content: "" }));
          const derived = advanceStage(
            prevMeta.stage as any,
            deriveStage({ phase: detectPhase(pseudoHistory, messageText), userMessage: messageText, history: pseudoHistory })
          );
          if (derived !== prevMeta.stage) updateConvoMeta(client.id, senderId, { stage: derived });
        } catch { /* tracking is best-effort */ }

        // Contact capture — emails/phones in messages get pinned to the lead
        const contact = extractContactInfo(messageText);
        if (contact.email || contact.phone) {
          const existing = getConvoMeta(client.id, senderId).contact || {};
          updateConvoMeta(client.id, senderId, { contact: { ...existing, ...contact } });
          logger.info("Contact info captured", { clientId: client.id, senderId, ...contact });
        }
        // Story context — know what triggered the DM
        if (event.message.reply_to?.story) {
          updateConvoMeta(client.id, senderId, { context: "replied to your story" });
        }

        // ── OBSERVE MODE: hard stop before any AI path. Message is logged
        // and visible in the dashboard; nothing gets sent, ever. ──
        if (isObserveMode(client.id)) {
          logger.info("Observe mode — DM logged, AI stays silent", { clientId: client.id, senderId });
          continue;
        }

        // ── Escalated conversations wait for a human — no AI, no exceptions ──
        const meta = getConvoMeta(client.id, senderId);
        if (meta.needsHuman) {
          logger.info("Conversation escalated — waiting on human, message logged only", { clientId: client.id, senderId });
          continue;
        }

        // ── Away mode — AI covers everything while the coach is out ──
        const away = isAway(client.id);

        // ── Percentage-based distribution — is this lead AI's or a human's? ──
        const assignment = getAssignment(client, senderId);
        if (assignment === "human" && !away) {
          logger.info("Lead assigned to human setter — message logged only", { clientId: client.id, senderId });
          continue;
        }

        // ── Tag rules — does the AI handle this lead type? ──
        const tagBlock = tagBlocksAI(client, senderId);
        if (tagBlock && !away) {
          logger.info("Tag rules route this lead to a human", { clientId: client.id, senderId, reason: tagBlock });
          continue;
        }

        // ── Check if AI is active for this conversation ──
        if (away) {
          // Away mode: AI handles every conversation until the coach is back
          await resumeConversation(client.id, senderId);
        } else if (client.triggerKeywords?.length) {
          const msgLower = messageText.toLowerCase();
          const hasKeyword = client.triggerKeywords.some((kw) => msgLower.includes(kw.toLowerCase()));

          if (hasKeyword) {
            // Keyword detected — activate AI for this conversation
            await resumeConversation(client.id, senderId);
            logger.info("Trigger keyword detected, AI activated", { clientId: client.id, senderId });
            // Continue to AI processing below
          } else {
            // No keyword — check if AI was previously activated
            // Note: new conversations default to ai_paused=true (set by logMessageToSupabase above)
            const paused = await isConversationPaused(client.id, senderId);
            if (paused) {
              // AI not active — message already logged above, just skip AI processing
              logger.info("No AI active for this conversation, message logged only", { clientId: client.id, senderId });
              continue;
            }
            // AI is active (ai_paused=false, was previously activated) — continue to processing
          }
        } else {
          // No trigger keywords configured — AI handles all DMs
          const paused = await isConversationPaused(client.id, senderId);
          if (paused) {
            // New conversation (no local history) → auto-activate AI
            const hasLocalHistory = conversationHasHistory(client.id, senderId);
            if (!hasLocalHistory) {
              await resumeConversation(client.id, senderId);
              logger.info("Auto-activating AI for new conversation", { clientId: client.id, senderId });
            } else {
              // Existing conversation paused by coach or AI — respect it
              logger.info("Conversation paused, skipping AI", { clientId: client.id, senderId });
              continue;
            }
          }
        }

        const hasHistory = conversationHasHistory(client.id, senderId);

        // ── TIER 1: Instant filter (zero cost) ──
        const filterResult = instantFilter(messageText, event, hasHistory);
        if (filterResult.action === "skip") {
          logger.info("Tier 1 skip", { clientId: client.id, senderId, reason: filterResult.reason });
          continue;
        }

        // ── TIER 2: Haiku classification for ambiguous messages ──
        let leadScore = { score: 5, intent: "warm_lead", reason: "passed_filter" };
        if (filterResult.action === "classify") {
          leadScore = await classifyWithHaiku(messageText, client.audience || "people looking for help");
          logger.info("Tier 2 classified", { clientId: client.id, senderId, score: leadScore.score, intent: leadScore.intent });
          // Real classification can move a lead's tag in either direction
          applyAutoTag(client.id, senderId, leadScore.score);
        } else {
          // Default score only sets an initial tag — never downgrades a hot lead
          applyAutoTag(client.id, senderId, leadScore.score, { onlyUpgrade: true });
        }

        // ── TIER 3: Smart routing ──
        const rateStatus = rateLimiter.getStatus(client.id);
        const routing = routeLead(leadScore, hasHistory, rateStatus);

        if (routing.action === "ignore") {
          logger.info("Tier 3 ignore", { clientId: client.id, senderId, reason: routing.reason });
          continue;
        }

        // Haiku ack — cheap 2-word reply for low-score returning users
        if (routing.action === "haiku_ack" && client.instagram?.accessToken) {
          const ack = await generateHaikuAck(client, messageText);
          const ig = client.instagram;
          await sendTypingOn(ig.accountId, ig.accessToken, senderId);
          await sleep(3000 + Math.random() * 5000);
          await sendInstagramText(ig.accountId, ig.accessToken, senderId, ack);
          rateLimiter.recordSent(client.id);
          logger.info("Haiku ack sent", { clientId: client.id, senderId, ack });
          continue;
        }

        // Queue for full Sonnet processing (with phase/score context)
        queueMessage(client, senderId, messageText, {
          phaseOverride: routing.startPhase,
          leadScore: leadScore.score,
        });
      }
    }
  } catch (error: any) {
    logger.error("Webhook processing error", { error: error.message });
  }
});

// ── Process a single incoming message ──
async function processMessage(
  client: ReturnType<typeof loadClient> & {},
  senderId: string,
  messageText: string,
  context: MessageContext = {}
): Promise<void> {
  // Belt to the webhook's suspenders: also blocks debounced queue flushes
  // and the deploy-ai immediate-reply path.
  if (isObserveMode(client.id)) {
    logger.info("Observe mode — processMessage blocked", { clientId: client.id, senderId });
    return;
  }
  const startTime = Date.now();

  const payload: WebhookPayload = {
    subscriber_id: senderId,
    ig_scoped_id: senderId,
    last_input_text: messageText,
  };

  // Get AI response (with phase/score context from routing)
  const { reply, intent, shouldShowBookingLink, useVoice } = await handleMessage(client, payload, {
    phaseOverride: context.phaseOverride,
    leadScore: context.leadScore,
  });

  // Detect [END] tag — AI wants to close this conversation
  const aiEnded = /\[END\]/i.test(reply);

  // Strip [END] tag and split reply into parts
  const cleanReply = reply.replace(/\s*\[END\]\s*/gi, "").trim();
  const parts = cleanReply
    .split("|||")
    .map((s) => s.replace(/\n/g, " ").replace(/[—–-]/g, "").trim())
    .filter(Boolean);

  // ── Smart escalation — hold the reply and hand off when confidence is low ──
  const history = loadHistory(client.id, senderId);
  const escalation = await assessEscalation(client, messageText, cleanReply, history);
  if (escalation.escalate) {
    // The draft never went out — remove it from history so the record is honest
    const last = history[history.length - 1];
    if (last?.role === "assistant" && last.content === reply) {
      saveHistory(client.id, senderId, history.slice(0, -1));
    }
    await escalateConversation(client.id, senderId, escalation.reason || "AI confidence low", parts.join(" "));
    recordAwayActivity(client.id, senderId, { escalated: true });
    logger.info("Reply held — escalated to human", { clientId: client.id, senderId, reason: escalation.reason });
    return;
  }

  const ig = client.instagram;
  if (!ig?.accessToken) return;

  // Detect phase for delay + voice strategy
  const phase = context.phaseOverride || detectPhase([], messageText);
  const delayMultiplier = rateLimiter.getDelayMultiplier(client.id);

  // ── Strategic delay — feel human, protect rate limit ──
  const replyDelay = calculateDelay(phase, delayMultiplier);
  logger.info("Strategic delay", { clientId: client.id, senderId, phase, delay: Math.round(replyDelay / 1000) + "s" });
  await sendTypingOn(ig.accountId, ig.accessToken, senderId);
  await sleep(replyDelay);

  // ── Voice-first strategy — voice REPLACES text when phase warrants it ──
  const useVoiceForPhase = shouldUseVoiceForPhase(phase, parts.length, !!client.voice);

  if ((useVoice || useVoiceForPhase) && client.voice) {
    // Send voice note INSTEAD of text (saves rate limit — 1 msg vs 2-3)
    try {
      const ttsText = reply.replace(/\|\|\|/g, ". ").replace(/\s+/g, " ").trim();
      const audioPath = await generateSpeech(ttsText, client.voice.elevenLabsVoiceId, {
        stability: client.voice.stability,
        similarityBoost: client.voice.similarityBoost,
        style: client.voice.style,
      });
      const filename = path.basename(audioPath);
      const audioUrl = `${config.baseUrl}/audio/${filename}`;
      await sendInstagramAudio(ig.accountId, ig.accessToken, senderId, audioUrl);
      rateLimiter.recordSent(client.id);
      logger.info("Voice note sent (replaces text)", { clientId: client.id, senderId, phase });
    } catch (err) {
      // Voice failed — fall back to text
      logger.error("Voice note failed, falling back to text", { clientId: client.id, error: (err as Error).message });
      for (const part of parts) {
        await sendInstagramText(ig.accountId, ig.accessToken, senderId, part);
        rateLimiter.recordSent(client.id);
      }
    }
  } else {
    // ── Text-only path ──
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        const typeDelay = Math.min(parts[i].length * 40, 5000) + 1500;
        await sendTypingOn(ig.accountId, ig.accessToken, senderId);
        await sleep(typeDelay);
      }
      await sendInstagramText(ig.accountId, ig.accessToken, senderId, parts[i]);
      rateLimiter.recordSent(client.id);
    }
  }

  // Only send booking link when user explicitly confirmed
  const userConfirmed = /\b(yes|yeah|yep|sure|ok|send it|drop it|i'm in|let's go|go ahead|send me|drop me|i want)\b/i.test(messageText);
  if (shouldShowBookingLink && userConfirmed) {
    const link = client.links?.booking?.url || client.links?.vsl?.url || client.links?.payment?.url;
    if (link) {
      // Wrap in a tracked link — if they never click it, the leak nudger follows up
      const tracked = createTrackedLink(client.id, senderId, link, "booking");
      await sendTypingOn(ig.accountId, ig.accessToken, senderId);
      await sleep(2000 + Math.random() * 2000);
      await sendInstagramText(ig.accountId, ig.accessToken, senderId, tracked.url);
      rateLimiter.recordSent(client.id);
    }
  }

  // If AI ended the conversation, pause it so we leave them on seen going forward
  if (aiEnded) {
    await pauseConversation(client.id, senderId, "ai_ended");
    logger.info("AI ended conversation — paused", { clientId: client.id, senderId });
  }

  // Track this exchange for the away-mode debrief
  const convoMeta = getConvoMeta(client.id, senderId);
  recordAwayActivity(client.id, senderId, {
    stage: convoMeta.stage,
    booked: convoMeta.stage === "booked",
  });

  logger.info("Response complete", {
    clientId: client.id,
    senderId,
    intent,
    useVoice,
    aiEnded,
    parts: parts.length,
    duration: Date.now() - startTime,
  });
}

// ── Dynamic suggested replies based on conversation context ──
function getSuggestions(intent: string, aiReply: string, showBooking: boolean): string[] {
  const r = aiReply.toLowerCase();

  // AI asked a question — suggest answers
  if (r.includes("what do you") || r.includes("what's your") || r.includes("where's your") || r.includes("tell me about")) {
    return [
      "I run an agency doing about $10k/mo",
      "I'm a coach but struggling to get clients",
      "honestly I'm just getting started",
    ];
  }

  if (r.includes("how long") || r.includes("how many")) {
    return [
      "about 6 months now",
      "over a year, maybe two",
      "just started a few weeks ago",
    ];
  }

  if (r.includes("what do you think is missing") || r.includes("holding you back") || r.includes("bottleneck")) {
    return [
      "I think it's my sales process",
      "I don't have enough leads coming in",
      "honestly I'm not sure, that's why I'm here",
    ];
  }

  if (r.includes("where") && (r.includes("want it to be") || r.includes("want to be") || r.includes("goal"))) {
    return [
      "I want to hit $50k/mo consistently",
      "I just want to replace my 9-5 income",
      "$100k months, that's the goal",
    ];
  }

  if (r.includes("do you want") && r.includes("help")) {
    return [
      "yeah for sure, what do you have?",
      "depends, what does it look like?",
      "I'm open to it, tell me more",
    ];
  }

  if (r.includes("cool if i") || r.includes("want me to send") || r.includes("drop you the link") || r.includes("want the link")) {
    return [
      "yeah send it over!",
      "sure, drop the link",
      "how much is it first?",
    ];
  }

  if (showBooking) {
    return [
      "just booked, see you there!",
      "what exactly happens on the call?",
      "I need to check my schedule first",
    ];
  }

  // Price/cost questions from the AI
  if (intent === "price") {
    return [
      "okay that makes sense",
      "is there a payment plan?",
      "I need to think about it",
    ];
  }

  // After AI shared social proof or pitched
  if (r.includes("client") || r.includes("helped") || r.includes("results")) {
    return [
      "that's impressive, tell me more",
      "how long did that take them?",
      "would that work for my situation?",
    ];
  }

  // AI greeted or acknowledged
  if (r.includes("appreciate") || r.includes("cool") || r.includes("thanks for")) {
    return [
      "I heard about your elite program",
      "I saw your content and want to learn more",
      "a friend referred me to you",
    ];
  }

  // Default suggestions
  return [
    "tell me more about what you do",
    "how much does it cost?",
    "I'm interested but not sure yet",
  ];
}

// ── Demo niche + vehicle configs ──

const NICHE_CONFIGS: Record<string, { audience: string; offers: any[]; qualification: string[]; socialProof: string[]; objections: Record<string, string> }> = {
  fitness: {
    audience: "People who want to lose fat, build muscle, and transform their physique. Usually frustrated with their current body, have tried stuff before but nothing stuck.",
    offers: [{
      name: "Online Coaching Program",
      price: "discussed on call",
      description: "1-on-1 coaching — custom training, nutrition, and accountability. We build a plan around your life and make sure you actually follow through.",
      spotsAvailable: "limited spots to keep coaching quality high",
      whenToOffer: "After they've told you about their goals, what they've tried, and what's holding them back",
      sellingPoints: ["fully custom plan built around your schedule", "direct coaching not some cookie cutter PDF", "accountability so you actually stick with it", "clients typically see visible results within 4-6 weeks"],
    }],
    qualification: ["What's their current situation and how long have they been training?", "What's their main goal — fat loss, muscle gain, or both?", "What have they tried before that didn't work?", "Are they ready to commit and be consistent?"],
    socialProof: ["had a client come in at 230lbs, within 12 weeks he was down to 195 and actually had abs for the first time", "one guy was stuck at the same weight for over a year doing random programs, we restructured everything and he dropped 20lbs in 8 weeks", "another client was a busy dad working 60hr weeks, we built a plan around his schedule and he's in the best shape of his life"],
    objections: { "can I just get a plan": "I could but that's not why you're stuck. you probably already know what to eat and how to train. it's the consistency and accountability that's missing. that's what coaching fixes" },
  },
  dating: {
    audience: "Men who want to improve their dating life, build confidence, and attract higher quality partners. Usually frustrated with their results, feel stuck, or just got out of a relationship.",
    offers: [{
      name: "Dating Mastery Coaching",
      price: "discussed on call",
      description: "Private coaching program where we work on your confidence, communication, and social skills. Not pickup lines — real self-improvement that carries over into every area of life.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've opened up about their dating struggles and what they want",
      sellingPoints: ["this isn't pickup artist stuff, it's real confidence building", "we work on your specific sticking points", "most guys see a complete shift within the first month", "it's about becoming someone women are naturally drawn to"],
    }],
    qualification: ["What's their current dating situation?", "What do they feel is holding them back?", "Have they tried to improve this before?", "What does their ideal dating life look like?"],
    socialProof: ["had a guy who hadn't been on a date in 2 years, within 6 weeks he was going on 2-3 dates a week", "one client said he always got friend-zoned, we fixed his energy and communication and now he's in a relationship with someone way out of his old league", "another dude was terrified of approaching, within a month he was starting conversations naturally everywhere he went"],
    objections: { "isn't this just pickup artist stuff": "nah that's the opposite of what we do. this is about real confidence and self improvement that makes you genuinely attractive, not manipulative tricks" },
  },
  ecommerce: {
    audience: "People who want to build or scale an online store — dropshipping, branded products, or DTC. Usually starting out or stuck under $10k/mo and want to break through.",
    offers: [{
      name: "Ecom Scaling Program",
      price: "discussed on call",
      description: "Private mentorship where we build out your entire ecom business — product research, store optimization, ads, and scaling systems.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've told you about their store, revenue, and what's not working",
      sellingPoints: ["we've helped students go from zero to $50k/mo stores", "not theory, these are the exact systems we use daily", "you get direct mentorship not just a course", "most students see their first profitable month within 30 days"],
    }],
    qualification: ["Do they have a store already or starting from scratch?", "What's their current revenue?", "What's their biggest bottleneck right now — product, ads, or conversions?", "How much are they willing to invest to scale?"],
    socialProof: ["one student went from $0 to $32k/mo in his first 60 days using our product research method", "another was spending $2k/mo on ads with no profit, we rebuilt her campaigns and she hit $15k profit the next month", "had a guy with a dead store, we repositioned his brand and he did $80k in the next quarter"],
    objections: { "isn't dropshipping dead": "not even close. the guys saying that are doing it wrong. we focus on branded stores and winning products, not the stuff from 2018" },
  },
  realestate: {
    audience: "People who want to build wealth through real estate — flipping, rentals, Airbnb, or wholesaling. Usually have some capital but don't know how to get started or scale.",
    offers: [{
      name: "Real Estate Mentorship",
      price: "discussed on call",
      description: "Hands-on mentorship where we walk you through your first (or next) deal. Deal analysis, financing, negotiation, and building a portfolio.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've told you about their goals and current situation",
      sellingPoints: ["we've done over 100 deals ourselves", "you get walked through real deals not hypotheticals", "most mentees close their first deal within 90 days", "we teach you to find deals others miss"],
    }],
    qualification: ["What's their experience with real estate?", "Do they have capital to invest or are they starting with none?", "What strategy interests them — flipping, rentals, Airbnb, wholesaling?", "What's their timeline and income goal?"],
    socialProof: ["one mentee closed his first wholesale deal within 5 weeks and made $12k assignment fee", "another student bought her first rental property and it cash flows $1,800/mo", "had a guy who was paralyzed by analysis, we walked him through his first flip and he netted $35k"],
    objections: { "don't I need a lot of money to start": "not necessarily. wholesaling requires zero capital and we've had students start with creative financing. the call is where I look at your situation and figure out the best path" },
  },
  trading: {
    audience: "People who want to learn trading — forex, crypto, or stocks. Usually been watching charts but not consistently profitable, or haven't started yet and want guidance.",
    offers: [{
      name: "Trading Mentorship",
      price: "discussed on call",
      description: "Private mentorship where you learn our exact strategy — entries, exits, risk management, and the psychology behind consistent profitability.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've told you about their trading experience and what they struggle with",
      sellingPoints: ["this is the exact strategy that made us consistently profitable", "you learn risk management most traders ignore", "live trade reviews so you learn in real time", "most students become profitable within 2-3 months"],
    }],
    qualification: ["How long have they been trading?", "Are they profitable or still losing?", "What markets do they trade — forex, crypto, stocks?", "What's their main struggle — entries, risk management, emotions?"],
    socialProof: ["one student went from blowing accounts to consistently pulling $3-5k/mo from a $10k account", "another was trading for 2 years with no consistency, within 8 weeks of our mentorship he had his first profitable month", "had a complete beginner who was funding his account within 6 weeks using our strategy"],
    objections: { "isn't trading just gambling": "only if you don't have a strategy and risk management. what we teach is systematic with clear rules. it's a skill like anything else" },
  },
  smma: {
    audience: "People who want to start or scale a social media marketing agency or grow their personal brand on social media. They see others blowing up online and want to do the same.",
    offers: [{
      name: "Growth Accelerator Program",
      price: "discussed on call",
      description: "We help you build a content system, grow your audience, and monetize it — whether that's an agency, brand deals, or your own offer.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've told you about their current following, content, and goals",
      sellingPoints: ["we've grown accounts from 0 to 100k+", "it's a system not luck, we show you exactly what works", "you learn content, growth, and monetization together", "most clients see significant growth within the first 30 days"],
    }],
    qualification: ["What platform are they focused on?", "How big is their current following?", "Are they trying to build a personal brand or an agency?", "What's their monetization goal?"],
    socialProof: ["one client went from 2k to 50k followers in 3 months using our content framework", "another was posting daily with no growth, we restructured her strategy and she gained 20k in 6 weeks", "had an agency owner go from $3k/mo to $25k/mo just by fixing his outreach and positioning"],
    objections: { "the algorithm keeps changing": "that's exactly why you need a strategy that's based on principles, not hacks. the fundamentals of content that connects don't change" },
  },
  business: {
    audience: "Entrepreneurs, agency owners, coaches, and online business owners who want to scale their revenue. Usually doing $5k-50k/mo and want to hit $100k+. They're grinding but something is off.",
    offers: [{
      name: "Business Scaling Program",
      price: "discussed on call",
      description: "Private coaching program where we rebuild your client acquisition system. Offer positioning, outreach, sales, fulfillment. Everything you need to scale.",
      spotsAvailable: "limited spots, we keep it small",
      whenToOffer: "After they've told you about their business, revenue, and bottleneck",
      sellingPoints: ["we've helped over 200 businesses scale past $100k/mo", "it's the exact systems we use in our own businesses", "you get direct access not some course", "most clients see ROI within the first 30 days"],
    }],
    qualification: ["What's their current business/offer?", "Where's their revenue at and where do they want it?", "What do they think is their main bottleneck?", "Are they coachable and ready to invest in growth?"],
    socialProof: ["had a guy come in doing $8k/mo, within 90 days he crossed $45k", "one agency owner was stuck at $15k/mo for over a year, we rebuilt her outreach and she hit $67k the next month", "another dude was spending $5k/mo on ads with barely any return, we restructured everything and he's doing $30k/mo profitably"],
    objections: { "I've been burned before": "I get that, a lot of people in this space are full of it. that's exactly why I do a call first so you can see if this is real and if we're the right fit" },
  },
  other: {
    audience: "People who are interested in transforming a specific area of their life or business. They know they need help but aren't sure where to start.",
    offers: [{
      name: "Coaching Program",
      price: "discussed on call",
      description: "A private coaching program tailored to your specific situation. We figure out exactly where you are, where you want to be, and build the roadmap to get there.",
      spotsAvailable: "limited spots",
      whenToOffer: "After they've opened up about their situation and goals",
      sellingPoints: ["completely personalized to your situation", "direct access to coaching and accountability", "proven framework that works across any niche", "most clients see real progress within the first month"],
    }],
    qualification: ["What area of their life/business are they trying to improve?", "What have they tried before?", "What does success look like for them?", "Are they ready to commit to the process?"],
    socialProof: ["we've helped hundreds of people break through their plateau and get real results", "most clients say they wish they started sooner", "the framework works because it's built around YOUR specific situation, not a one-size-fits-all approach"],
    objections: {},
  },
};

const VEHICLE_CONFIGS: Record<string, { instruction: string; linkLabel: string }> = {
  "anti-vsl": {
    instruction: "The selling vehicle is an Anti-VSL — a short raw video that explains the offer honestly. When they're qualified and interested tell them you recorded a quick video that breaks down exactly how it works. Ask if you should send it. The system will send the link when they confirm. NEVER say 'no fluff' or 'no hype' or any cliche marketing phrases.",
    linkLabel: "Watch the video",
  },
  "pilot-program": {
    instruction: "The selling vehicle is a Pilot Program — position the offer as a brand new beta/pilot program you're testing with a small group. This creates urgency and exclusivity. Frame it like 'we're actually running a pilot right now with a small group, I could see if there's still a spot for you.' Make them feel like they're getting early access to something not yet public.",
    linkLabel: "Apply for the pilot",
  },
  "voice-injection": {
    instruction: "The selling vehicle is Voice Injection — at the key moment when you're about to pitch, the system will send a voice note instead of text. This builds massive trust because they hear the real person. When pitching, be extra conversational and authentic because your words will be spoken aloud.",
    linkLabel: "Book your call",
  },
  "direct-checkout": {
    instruction: "The selling vehicle is Direct To Checkout — there's no call. When they're ready, you send them straight to a checkout/payment page. Keep the offer simple and the price reasonable enough that they don't need a call to decide. Frame it as 'I can send you the link to get started right now if you want.'",
    linkLabel: "Get started",
  },
  "calendar-link": {
    instruction: "The selling vehicle is a Calendar Link — the goal is to book them on a free strategy call. The call is where the actual sale happens. Never discuss pricing in DMs. Frame the call as valuable on its own: 'worst case you walk away with a clear game plan.' When they're ready, ask if they want the link to book a time.",
    linkLabel: "Book your free call",
  },
};

function buildDemoOverrides(niche?: string, vehicle?: string): Partial<import("./types").ClientConfig> {
  const overrides: Partial<import("./types").ClientConfig> = {};
  const nicheKey = (niche || "").toLowerCase().replace(/[^a-z]/g, "");
  const nicheConfig = NICHE_CONFIGS[nicheKey];

  if (nicheConfig) {
    overrides.audience = nicheConfig.audience;
    overrides.offers = nicheConfig.offers;
    overrides.qualification = nicheConfig.qualification;
    overrides.socialProof = nicheConfig.socialProof;
    overrides.objections = nicheConfig.objections;
  }

  const vehicleKey = (vehicle || "").toLowerCase().replace(/\s+/g, "-");
  const vehicleConfig = VEHICLE_CONFIGS[vehicleKey];

  let extraInstructions = "";
  if (vehicleConfig) {
    extraInstructions = vehicleConfig.instruction;
  }

  overrides.customInstructions = `This is a demo conversation. The person is a potential customer for a ${niche || "coaching"} offer. ${extraInstructions}`.trim();

  return overrides;
}

// ── Demo endpoint for website widget (no Instagram, just text) ──
app.post("/demo/:clientId", async (req, res) => {
  // Allow CORS for the demo site
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");

  const clientId = req.params.clientId;
  const client = loadClient(clientId);
  if (!client) {
    res.status(404).json({ error: "Unknown client" });
    return;
  }

  const { session_id, message, niche, vehicle } = req.body;
  if (!session_id || !message) {
    res.status(400).json({ error: "session_id and message required" });
    return;
  }

  // Apply niche/vehicle overrides for the demo
  const demoClient = { ...client };
  if (niche || vehicle) {
    const overrides = buildDemoOverrides(niche, vehicle);
    if (overrides.audience) demoClient.audience = overrides.audience;
    if (overrides.offers) demoClient.offers = overrides.offers;
    if (overrides.qualification) demoClient.qualification = overrides.qualification;
    if (overrides.objections) demoClient.objections = { ...demoClient.objections, ...overrides.objections };
    if (overrides.socialProof) demoClient.socialProof = overrides.socialProof;
    if (overrides.customInstructions) demoClient.customInstructions = overrides.customInstructions;
  }

  try {
    const payload: WebhookPayload = {
      subscriber_id: `demo_${session_id}`,
      last_input_text: message,
    };

    const { reply, intent, shouldShowBookingLink, suggestions } = await handleMessage(demoClient, payload);

    const cleanReply = reply.replace(/\s*\[END\]\s*/gi, "").trim();
    const parts = cleanReply
      .split("|||")
      .map((s) => s.replace(/\n/g, " ").replace(/[—–-]/g, "").trim())
      .filter(Boolean);

    res.json({
      messages: parts,
      intent,
      booking_url: shouldShowBookingLink ? (client.links?.booking?.url || client.links?.vsl?.url || null) : null,
      suggestions: suggestions.length ? suggestions : getSuggestions(intent, reply, shouldShowBookingLink),
    });
  } catch (error: any) {
    logger.error("Demo error", { clientId, error: error.message });
    res.json({
      messages: ["hey give me one sec, something glitched. try again!"],
      intent: "error",
      booking_url: null,
    });
  }
});

// CORS preflight for demo
app.options("/demo/:clientId", (_req, res) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  res.header("Access-Control-Allow-Methods", "POST");
  res.sendStatus(204);
});

// ── Admin endpoints ──

// Reload client config without restart
app.post("/reload/:clientId", (req, res) => {
  const client = reloadClient(req.params.clientId);
  res.json({ status: client ? "reloaded" : "not_found" });
});

// Reset conversation
app.post("/reset/:clientId/:subscriberId", (req, res) => {
  clearHistory(req.params.clientId, req.params.subscriberId);
  res.json({ status: "cleared" });
});

// Pause AI for a conversation (manual takeover)
app.post("/pause/:clientId/:subscriberId", async (req, res) => {
  await pauseConversation(req.params.clientId, req.params.subscriberId, "dashboard");
  res.json({ status: "paused" });
});

// Resume AI for a conversation
app.post("/resume/:clientId/:subscriberId", async (req, res) => {
  await resumeConversation(req.params.clientId, req.params.subscriberId);
  res.json({ status: "resumed" });
});

// Deploy AI — activate AI for a conversation (sets ai_paused=false)
// Checks for unreplied messages and responds immediately if found
app.post("/deploy-ai/:clientId/:subscriberId", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  const client = loadClient(clientId);
  if (!client) {
    res.status(404).json({ error: "Client not found" });
    return;
  }
  if (isObserveMode(clientId)) {
    res.status(409).json({ error: "Client is in observe mode — the AI never replies until observe mode is turned off." });
    return;
  }

  await resumeConversation(clientId, subscriberId);

  // Check Supabase for unreplied messages from the lead
  let hasUnreplied = false;
  if (supabase) {
    try {
      const { data: rows } = await supabase
        .from("conversations")
        .select("messages")
        .eq("client_id", clientId)
        .eq("subscriber_id", subscriberId)
        .order("message_count", { ascending: false })
        .limit(1);

      const convo = rows?.[0];
      if (convo?.messages?.length) {
        const lastMsg = convo.messages[convo.messages.length - 1];

        if (lastMsg.role === "user") {
          hasUnreplied = true;

          // Sync full conversation history (minus last user msg) to file-based history
          // so AI has context from manual coach replies during the pause
          const priorMessages = convo.messages.slice(0, -1).map((m: any) => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          }));
          saveHistory(clientId, subscriberId, priorMessages);

          // Process the unreplied message immediately (non-blocking)
          logger.info("Deploy AI: unreplied message found, responding now", {
            clientId, subscriberId, text: lastMsg.content,
          });
          processMessage(client, subscriberId, lastMsg.content).catch((err) => {
            logger.error("Deploy AI: auto-reply failed", {
              clientId, subscriberId, error: err.message,
            });
          });
        }
      }
    } catch (err: any) {
      logger.error("Deploy AI: Supabase check failed", { clientId, subscriberId, error: err.message });
    }
  }

  res.json({
    ok: true,
    message: hasUnreplied
      ? "AI deployed and responding to unreplied message now."
      : "AI deployed. Will respond to next incoming message.",
  });
});

// ── Conversations (dashboard inbox) ──

app.get("/conversations/:clientId", async (req, res) => {
  const { clientId } = req.params;
  const tag = typeof req.query.tag === "string" ? req.query.tag : undefined;

  if (supabase) {
    const baseCols = "id, subscriber_id, ig_username, ig_name, message_count, outcome, phase, stage, tags, needs_human, escalation_reason, suggested_reply, ai_paused, lead_score, last_message_at, messages";
    // Newer columns need supabase-revenue-migration.sql — degrade gracefully without them
    for (const cols of [`${baseCols}, ai_summary, deal_value, cash_collected`, baseCols]) {
      try {
        let query = supabase
          .from("conversations")
          .select(cols)
          .eq("client_id", clientId)
          .order("last_message_at", { ascending: false })
          .limit(200);
        if (tag) query = query.contains("tags", [tag]);
        const { data, error } = await query;
        if (!error && data) {
          // Ship only the last message per row — the list doesn't need full threads
          const slim = (data as any[]).map(({ messages, ...row }) => ({
            ...row,
            last_message: Array.isArray(messages) && messages.length ? messages[messages.length - 1] : null,
          }));
          res.json({ source: "supabase", conversations: slim });
          return;
        }
      } catch { /* try narrower select, then file store */ }
    }
  }

  res.json({ source: "files", conversations: listByTag(clientId, tag) });
});

// 4s micro-cache so the dashboard's polling doesn't hammer Supabase and
// every button click feels snappy on refetch
const detailCache = new Map<string, { at: number; body: any }>();

app.get("/conversations/:clientId/:subscriberId", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  const cacheId = `${clientId}:${subscriberId}`;
  const hit = detailCache.get(cacheId);
  if (hit && Date.now() - hit.at < 4000) { res.json(hit.body); return; }
  // Local files only exist when the AI engaged on this container; Supabase has
  // the full log (incl. observe-mode DMs and pre-deploy history) — use the
  // richer of the two.
  let messages = loadHistory(clientId, subscriberId);
  if (supabase) {
    try {
      const { data: rows } = await supabase
        .from("conversations")
        .select("messages")
        .eq("client_id", clientId)
        .eq("subscriber_id", subscriberId)
        .order("message_count", { ascending: false })
        .limit(1);
      const sbMessages = rows?.[0]?.messages;
      if (Array.isArray(sbMessages) && sbMessages.length > messages.length) {
        messages = sbMessages;
      }
    } catch { /* fall back to local */ }
  }
  const body = { meta: getConvoMeta(clientId, subscriberId), messages };
  detailCache.set(cacheId, { at: Date.now(), body });
  res.json(body);
});

// ── Smart escalation ──

// Conversations flagged "AI confidence low — human required"
app.get("/escalations/:clientId", (req, res) => {
  res.json({ escalations: listEscalations(req.params.clientId) });
});

// Human handled it — clear the flag (pass {"resumeAI": true} to hand back to AI)
app.post("/escalations/:clientId/:subscriberId/resolve", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  resolveEscalation(clientId, subscriberId);
  const resumeAI = req.body?.resumeAI === true;
  if (resumeAI) await resumeConversation(clientId, subscriberId);
  res.json({ status: "resolved", aiResumed: resumeAI });
});

// Draft a suggested reply for the human setter ("Use suggestion" flow)
app.post("/suggest/:clientId/:subscriberId", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  const client = loadClient(clientId);
  if (!client) {
    res.status(404).json({ error: "Unknown client" });
    return;
  }
  try {
    const suggestion = await generateSuggestedReply(client, loadHistory(clientId, subscriberId));
    updateConvoMeta(clientId, subscriberId, { suggestedReply: suggestion });
    res.json({ suggestion });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Away mode ──

app.get("/away/:clientId", (req, res) => {
  const session = getAwaySession(req.params.clientId);
  res.json({ away: session?.active === true, session });
});

app.post("/away/:clientId/start", (req, res) => {
  res.json(startAway(req.params.clientId));
});

// Ends away mode and returns the debrief: what the AI did while you were gone
app.post("/away/:clientId/end", async (req, res) => {
  const debrief = await endAway(req.params.clientId);
  if (!debrief) {
    res.status(400).json({ error: "Away mode is not active" });
    return;
  }
  res.json(debrief);
});

// ── A/B testing ──

app.get("/experiments/:clientId", (req, res) => {
  res.json({ experiments: getExperimentStats(req.params.clientId) });
});

// Body: { name, target?: "opener"|"objection"|"cta"|"custom", variants: [{ name?, instruction }, ...] }
app.post("/experiments/:clientId", (req, res) => {
  try {
    res.json(createExperiment(req.params.clientId, req.body || {}));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/experiments/:clientId/:experimentId/stop", (req, res) => {
  const exp = stopExperiment(req.params.clientId, req.params.experimentId);
  if (!exp) {
    res.status(404).json({ error: "Experiment not found" });
    return;
  }
  res.json(exp);
});

// ── Percentage-based distribution ──

app.get("/distribution/:clientId", (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) {
    res.status(404).json({ error: "Unknown client" });
    return;
  }
  res.json(getDistributionStats(client));
});

// Body: { percentage: 0-100 } — slice of NEW leads the AI handles
app.post("/distribution/:clientId", (req, res) => {
  const percentage = Number(req.body?.percentage);
  if (!Number.isFinite(percentage)) {
    res.status(400).json({ error: "percentage (0-100) required" });
    return;
  }
  res.json({ percentage: setAiPercentage(req.params.clientId, percentage) });
});

// ── Lead tags ──

app.get("/tags/:clientId", (req, res) => {
  const tag = typeof req.query.tag === "string" ? req.query.tag : undefined;
  res.json({ conversations: listByTag(req.params.clientId, tag) });
});

// Body: { add?: string[], remove?: string[] }
app.post("/tags/:clientId/:subscriberId", (req, res) => {
  const { clientId, subscriberId } = req.params;
  const add: string[] = Array.isArray(req.body?.add) ? req.body.add : [];
  const remove: string[] = Array.isArray(req.body?.remove) ? req.body.remove : [];
  if (add.length) addTags(clientId, subscriberId, add);
  if (remove.length) removeTags(clientId, subscriberId, remove);
  res.json(getConvoMeta(clientId, subscriberId));
});

app.get("/tag-rules/:clientId", (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) {
    res.status(404).json({ error: "Unknown client" });
    return;
  }
  res.json(getTagRules(client));
});

// Body: { aiHandles?: string[], humanHandles?: string[] }
app.post("/tag-rules/:clientId", (req, res) => {
  res.json(setTagRules(req.params.clientId, req.body || {}));
});

// ── Manual send: type in the dashboard, lands in their DMs ──
// Sending manually = taking over, so the AI pauses on this conversation.

app.post("/send/:clientId/:subscriberId", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  const client = loadClient(clientId);
  if (!client?.instagram?.accessToken) {
    res.status(400).json({ error: "This client has no Instagram credentials" });
    return;
  }
  let text = (req.body?.text || "").trim();
  const imageUrl = (req.body?.imageUrl || "").trim();
  if (!text && !imageUrl) {
    res.status(400).json({ error: "text or imageUrl required" });
    return;
  }
  try {
    // RU compose mode: translate + rewrite into the client's voice + rule check
    let adjusted = false, note = "";
    if (text && req.body?.translate) {
      const fitted = await voiceFitTranslate(client, loadHistory(clientId, subscriberId), text);
      text = fitted.english; adjusted = fitted.adjusted; note = fitted.note;
    }
    const ig = client.instagram;
    if (imageUrl) await sendInstagramImage(ig.accountId, ig.accessToken, subscriberId, imageUrl);
    if (text) await sendInstagramText(ig.accountId, ig.accessToken, subscriberId, text);
    rateLimiter.recordSent(clientId);
    const history = loadHistory(clientId, subscriberId);
    history.push({ role: "assistant", content: text || `[image] ${imageUrl}` });
    saveHistory(clientId, subscriberId, history);
    await logMessageToSupabase(clientId, subscriberId, text || `[image] ${imageUrl}`, "assistant_manual");
    await pauseConversation(clientId, subscriberId, "dashboard");
    res.json({ sent: true, aiPaused: true, english: text, adjusted, note });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Voice notes: typed text → the creator's cloned voice ──

app.post("/voice/:clientId/preview", async (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) { res.status(404).json({ error: "Unknown client" }); return; }
  try {
    const { url } = await generateVoiceNote(client, (req.body?.text || "").trim() || "hey just wanted to send you a quick voice note about this", {
      ambience: req.body?.ambience,
      stability: req.body?.stability,
      similarityBoost: req.body?.similarityBoost,
      style: req.body?.style,
    });
    res.json({ url, ambiences: ["none", ...Object.keys(AMBIENCE_PRESETS)] });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post("/voice/:clientId/:subscriberId/send", async (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) { res.status(404).json({ error: "Unknown client" }); return; }
  let text = (req.body?.text || "").trim();
  if (!text) { res.status(400).json({ error: "text required" }); return; }
  try {
    // RU compose mode: the lead hears fluent English in the creator's voice
    if (req.body?.translate) {
      const fitted = await voiceFitTranslate(client, loadHistory(client.id, req.params.subscriberId), text);
      text = fitted.english;
    }
    const { url } = await sendVoiceNote(client, req.params.subscriberId, text, { ambience: req.body?.ambience });
    rateLimiter.recordSent(client.id);
    await pauseConversation(client.id, req.params.subscriberId, "dashboard");
    res.json({ sent: true, url, english: text, aiPaused: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get("/voice-profile/:clientId", (req, res) => {
  res.json({ profile: getVoiceProfile(req.params.clientId) });
});

app.post("/voice-profile/:clientId/analyze", async (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) { res.status(404).json({ error: "Unknown client" }); return; }
  try {
    res.json({ profile: await analyzeVoiceProfile(client, req.body?.samples) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ── Copilot: three smart replies + structured summary ──

app.post("/suggestions/:clientId/:subscriberId", async (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) { res.status(404).json({ error: "Unknown client" }); return; }
  try {
    const suggestions = await suggestReplies(client, loadHistory(req.params.clientId, req.params.subscriberId), req.body?.instruction);
    res.json({ suggestions });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/summary/:clientId/:subscriberId", async (req, res) => {
  const client = loadClient(req.params.clientId);
  if (!client) { res.status(404).json({ error: "Unknown client" }); return; }
  try {
    res.json(await summarizeConversation(client, req.params.subscriberId, loadHistory(req.params.clientId, req.params.subscriberId)));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Lead timeline: every interaction, one scroll ──

app.get("/timeline/:clientId/:subscriberId", async (req, res) => {
  const { clientId, subscriberId } = req.params;
  const meta = getConvoMeta(clientId, subscriberId);
  const events: Array<{ at: string; type: string; label: string }> = [];

  if (meta.context) events.push({ at: meta.updatedAt || new Date().toISOString(), type: "context", label: `Entered via: ${meta.context}` });
  if (meta.bookedAt) events.push({ at: meta.bookedAt, type: "booked", label: "Call booked" });
  if (meta.escalatedAt) events.push({ at: meta.escalatedAt, type: "escalated", label: `Escalated: ${meta.escalationReason || "AI confidence low"}` });
  if (meta.dealValue) events.push({ at: meta.updatedAt || new Date().toISOString(), type: "revenue", label: `Deal won — $${meta.dealValue}${meta.cashCollected ? ` ($${meta.cashCollected} collected)` : ""}` });
  for (const n of meta.notes || []) events.push({ at: n.at, type: "note", label: `Note: ${n.text}` });

  const { links } = getLinksBoard(clientId);
  for (const l of links.filter((x) => x.subscriberId === subscriberId)) {
    events.push({ at: l.createdAt, type: "link", label: `${l.label} link sent` });
    if (l.clickedAt) events.push({ at: l.clickedAt, type: "click", label: `${l.label} link clicked` });
    if (l.nudgedAt) events.push({ at: l.nudgedAt, type: "nudge", label: "No-click follow-up sent" });
  }

  if (supabase) {
    try {
      const { data: rows } = await supabase
        .from("conversations").select("id, first_message_at")
        .eq("client_id", clientId).eq("subscriber_id", subscriberId)
        .order("message_count", { ascending: false }).limit(1);
      if (rows?.[0]) {
        if (rows[0].first_message_at) events.push({ at: rows[0].first_message_at, type: "start", label: "First message" });
        const { data: evts } = await supabase
          .from("conversation_events")
          .select("event_type, phase, created_at")
          .eq("conversation_id", rows[0].id)
          .order("created_at", { ascending: true }).limit(100);
        for (const e of evts || []) {
          if (e.event_type === "message_processed") continue; // too noisy
          events.push({ at: e.created_at, type: e.event_type, label: e.event_type.replace(/_/g, " ") + (e.phase ? ` (${e.phase})` : "") });
        }
        const { data: fus } = await supabase
          .from("follow_ups").select("follow_up_number, status, scheduled_at, sent_at")
          .eq("client_id", clientId).eq("subscriber_id", subscriberId);
        for (const f of fus || []) {
          events.push({ at: f.sent_at || f.scheduled_at, type: "follow_up", label: `Follow-up #${f.follow_up_number} ${f.status}` });
        }
      }
    } catch { /* timeline still works from local data */ }
  }

  events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  res.json({ events });
});

// ── Notes ──

app.post("/notes/:clientId/:subscriberId", (req, res) => {
  const text = (req.body?.text || "").trim();
  if (!text) { res.status(400).json({ error: "text required" }); return; }
  const meta = getConvoMeta(req.params.clientId, req.params.subscriberId);
  const notes = [...(meta.notes || []), { text, at: new Date().toISOString() }];
  res.json(updateConvoMeta(req.params.clientId, req.params.subscriberId, { notes }));
});

// ── Revenue tracking ──

app.post("/revenue/:clientId/:subscriberId", (req, res) => {
  const dealValue = Number(req.body?.dealValue) || 0;
  const cashCollected = Number(req.body?.cashCollected) || 0;
  const meta = updateConvoMeta(req.params.clientId, req.params.subscriberId, {
    dealValue, cashCollected,
    ...(dealValue > 0 ? { stage: "booked" as any } : {}),
  });
  res.json(meta);
});

// ── Comment triggers (keyword on a post → auto-DM) ──

app.get("/comment-triggers/:clientId", (req, res) => {
  res.json({ triggers: readJson(["settings", req.params.clientId, "comment-triggers"], []) });
});

app.post("/comment-triggers/:clientId", (req, res) => {
  const triggers = (Array.isArray(req.body?.triggers) ? req.body.triggers : [])
    .filter((t: any) => t?.keyword?.trim() && t?.reply?.trim())
    .map((t: any) => ({ keyword: t.keyword.trim(), reply: t.reply.trim() }));
  writeJson(["settings", req.params.clientId, "comment-triggers"], triggers);
  res.json({ triggers });
});

// ── Follow-ups: ghosted-lead recovery + custom reminders ──

app.get("/follow-ups/:clientId", async (req, res) => {
  res.json(await getFollowUpBoard(req.params.clientId));
});

app.post("/follow-ups/:clientId/auto", (req, res) => {
  res.json({ auto: setAutoFollowUp(req.params.clientId, req.body?.enabled === true) });
});

app.post("/follow-ups/:clientId/:subscriberId/send", async (req, res) => {
  const result = await sendFollowUpNow(req.params.clientId, req.params.subscriberId);
  res.status(result.sent ? 200 : 400).json(result);
});

app.post("/follow-ups/:clientId/:subscriberId/schedule", async (req, res) => {
  const result = await scheduleCustomFollowUp(req.params.clientId, req.params.subscriberId, Number(req.body?.days) || 1, req.body?.message);
  res.status(result.scheduled ? 200 : 400).json(result);
});

// ── Tracked links ──

app.get("/links/:clientId", (req, res) => {
  res.json(getLinksBoard(req.params.clientId));
});

// Public redirect — this is the link leads actually tap
app.get("/l/:id", (req, res) => {
  const destination = recordClick(req.params.id);
  if (!destination) { res.status(404).send("Link not found"); return; }
  res.redirect(302, destination);
});

// ── DM budget ──

app.get("/rate/:clientId", (req, res) => {
  res.json(rateLimiter.getStatus(req.params.clientId));
});

// ── Observe mode: hard kill switch on all AI-initiated sends ──

app.get("/observe/:clientId", (req, res) => {
  res.json({ observe: isObserveMode(req.params.clientId) });
});

app.post("/observe/:clientId", (req, res) => {
  res.json({ observe: setObserveMode(req.params.clientId, req.body?.enabled === true) });
});

// ── Research endpoints ──

app.post("/research/run", async (_req, res) => {
  try {
    const learnings = await analyzeConversations();
    res.json({ status: "complete", learnings });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/research/report", (_req, res) => {
  res.type("text/plain").send(getResearchReport());
});

app.get("/research/learnings", (_req, res) => {
  const learnings = loadLearnings();
  res.json(learnings || { status: "no_data" });
});

// Cleanup old audio every 30 min
setInterval(cleanupAudio, 30 * 60 * 1000);

// Load all clients on startup, then overlay durable Instagram connections
// (Supabase-backed, so OAuth tokens survive redeploys) and refresh stale tokens.
loadAllClients();
loadConnections()
  .then((connected) => {
    connected.forEach((id) => reloadClient(id));
    return refreshConnections();
  })
  .catch((err) => logger.error("Instagram connection load failed", { error: err.message }));
setInterval(() => refreshConnections().catch(() => {}), 24 * 3600 * 1000);

// ── Link-leak nudger: unclicked links get a follow-up before the lead is gone ──
async function nudgeUnclickedLinks(): Promise<void> {
  for (const clientId of listClients()) {
    if (!isAutoFollowUpEnabled(clientId)) continue;
    if (isObserveMode(clientId)) continue;
    const client = loadClient(clientId);
    if (!client?.instagram?.accessToken) continue;
    for (const link of getNudgeCandidates(clientId, 6)) {
      if (rateLimiter.getStatus(clientId).level === "critical") break;
      try {
        const ig = client.instagram;
        const nudge = "btw did that link come through for you?";
        await sendTypingOn(ig.accountId, ig.accessToken, link.subscriberId);
        await sleep(2000 + Math.random() * 3000);
        await sendInstagramText(ig.accountId, ig.accessToken, link.subscriberId, nudge);
        rateLimiter.recordSent(clientId);
        markNudged(clientId, link.id);
        const history = loadHistory(clientId, link.subscriberId);
        history.push({ role: "assistant", content: nudge });
        saveHistory(clientId, link.subscriberId, history);
        await logMessageToSupabase(clientId, link.subscriberId, nudge, "assistant");
        logger.info("No-click nudge sent", { clientId, subscriberId: link.subscriberId, linkId: link.id });
      } catch (err: any) {
        logger.error("No-click nudge failed", { clientId, linkId: link.id, error: err.message });
      }
    }
  }
}

app.listen(config.port, () => {
  logger.info(`AI Setter Pro running on port ${config.port}`);
  logger.info(`Clients: ${listClients().join(", ") || "none"}`);
  logger.info(`Webhook: ${config.baseUrl}/webhook`);
  logger.info(`Dashboard: ${config.baseUrl}/dashboard`);

  // Follow-up engine — per-client opt-in via the dashboard (Controls → Follow-ups).
  // detectAndScheduleFollowUps only touches clients with auto enabled;
  // processDueFollowUps also delivers manually scheduled reminders.
  setInterval(async () => {
    try {
      await detectAndScheduleFollowUps();
      await processDueFollowUps();
      await nudgeUnclickedLinks();
    } catch (err: any) {
      logger.error("Follow-up cycle failed", { error: err.message });
    }
  }, 30 * 60 * 1000);
});

export default app;
