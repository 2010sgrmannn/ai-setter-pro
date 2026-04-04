import express from "express";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { loadClient, reloadClient, listClients, findClientByIgAccount, loadAllClients } from "./clients";
import { handleMessage, clearHistory } from "./conversation";
import { generateSpeech, cleanupAudio } from "./elevenlabs";
import { sendInstagramText, sendInstagramAudio, sendTypingOn, sleep } from "./instagram";
import { WebhookPayload } from "./types";

const app = express();
app.use(express.json());

// Serve generated audio files
app.use("/audio", express.static(path.resolve(__dirname, "..", "audio")));

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok", clients: listClients(), timestamp: new Date().toISOString() });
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

// ── Meta Webhook — Receives all incoming Instagram DMs ──
app.post("/webhook", async (req, res) => {
  // Always respond 200 immediately — Meta requires this within 5 seconds
  res.sendStatus(200);

  try {
    const body = req.body;

    if (body.object !== "instagram") return;

    for (const entry of body.entry || []) {
      for (const event of entry.messaging || []) {
        // Skip non-message events (reads, deliveries, echoes)
        if (!event.message || event.message.is_echo) continue;

        const igAccountId = entry.id; // The Instagram account that received the DM
        const senderId = event.sender.id; // The person who sent the DM (IGSID)
        const messageText = event.message.text || "";

        if (!messageText.trim()) continue; // Skip non-text messages (stickers, reactions, etc.)

        logger.info("DM received", { igAccountId, senderId, text: messageText });

        // Find which client this Instagram account belongs to
        const client = findClientByIgAccount(igAccountId);
        if (!client) {
          logger.error("No client found for IG account", { igAccountId });
          continue;
        }

        // Process the message asynchronously (don't block the webhook response)
        processMessage(client, senderId, messageText).catch((err) => {
          logger.error("Message processing failed", {
            clientId: client.id,
            senderId,
            error: err.message,
          });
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
  messageText: string
): Promise<void> {
  const startTime = Date.now();

  // Build payload (same format the conversation engine expects)
  const payload: WebhookPayload = {
    subscriber_id: senderId,
    ig_scoped_id: senderId, // On Graph API, sender ID IS the IGSID
    last_input_text: messageText,
  };

  // Get AI response
  const { reply, intent, shouldShowBookingLink, useVoice } = await handleMessage(client, payload);

  // Split reply into parts
  const parts = reply
    .split("|||")
    .map((s) => s.replace(/\n/g, " ").replace(/[—–-]/g, "").trim())
    .filter(Boolean);

  // Send voice note first if needed
  if (useVoice && client.instagram.accessToken) {
    try {
      const ttsText = reply.replace(/\|\|\|/g, ". ").replace(/\s+/g, " ").trim();
      const audioPath = await generateSpeech(ttsText, client.voice.elevenLabsVoiceId, {
        stability: client.voice.stability,
        similarityBoost: client.voice.similarityBoost,
        style: client.voice.style,
      });
      const filename = path.basename(audioPath);
      const audioUrl = `${config.baseUrl}/audio/${filename}`;
      await sendInstagramAudio(
        client.instagram.accountId,
        client.instagram.accessToken,
        senderId,
        audioUrl
      );
      logger.info("Voice note sent", { clientId: client.id, senderId });
    } catch (err) {
      logger.error("Voice note failed", { clientId: client.id, error: (err as Error).message });
    }
  }

  // Send text messages with natural delays
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) {
      // Show typing indicator + delay between messages (feels like real texting)
      await sendTypingOn(client.instagram.accountId, client.instagram.accessToken, senderId);
      await sleep(2000 + Math.random() * 3000); // 2-5 second random delay
    }

    await sendInstagramText(
      client.instagram.accountId,
      client.instagram.accessToken,
      senderId,
      parts[i]
    );
  }

  // Send booking link if closing
  if (shouldShowBookingLink && client.bookingUrl) {
    await sleep(2000);
    await sendInstagramText(
      client.instagram.accountId,
      client.instagram.accessToken,
      senderId,
      client.bookingUrl
    );
  }

  logger.info("Response complete", {
    clientId: client.id,
    senderId,
    intent,
    useVoice,
    parts: parts.length,
    duration: Date.now() - startTime,
  });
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

  const { session_id, message } = req.body;
  if (!session_id || !message) {
    res.status(400).json({ error: "session_id and message required" });
    return;
  }

  try {
    const payload: WebhookPayload = {
      subscriber_id: `demo_${session_id}`,
      last_input_text: message,
    };

    const { reply, intent, shouldShowBookingLink } = await handleMessage(client, payload);

    const parts = reply
      .split("|||")
      .map((s) => s.replace(/\n/g, " ").replace(/[—–-]/g, "").trim())
      .filter(Boolean);

    res.json({
      messages: parts,
      intent,
      booking_url: shouldShowBookingLink ? client.bookingUrl : null,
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

// Cleanup old audio every 30 min
setInterval(cleanupAudio, 30 * 60 * 1000);

// Load all clients on startup
loadAllClients();

app.listen(config.port, () => {
  logger.info(`AI Setter Pro running on port ${config.port}`);
  logger.info(`Clients: ${listClients().join(", ") || "none"}`);
  logger.info(`Webhook: ${config.baseUrl}/webhook`);
});

export default app;
