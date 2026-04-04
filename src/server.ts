import express from "express";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { loadClient, reloadClient, listClients, findClientByIgAccount, loadAllClients } from "./clients";
import { handleMessage, clearHistory, conversationHasHistory } from "./conversation";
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

        // Check trigger keywords — if configured, only respond to matching DMs
        // Once a conversation exists (user already triggered once), always respond
        if (client.triggerKeywords?.length) {
          const msgLower = messageText.toLowerCase();
          const hasKeyword = client.triggerKeywords.some((kw) => msgLower.includes(kw.toLowerCase()));
          const hasHistory = conversationHasHistory(client.id, senderId);
          if (!hasKeyword && !hasHistory) {
            logger.info("Skipping DM — no trigger keyword and no existing conversation", { clientId: client.id, senderId, text: messageText });
            continue;
          }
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

  const ig = client.instagram;

  // Send voice note first if needed
  if (useVoice && ig?.accessToken && client.voice) {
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
      logger.info("Voice note sent", { clientId: client.id, senderId });
    } catch (err) {
      logger.error("Voice note failed", { clientId: client.id, error: (err as Error).message });
    }
  }

  // Send text messages with natural delays based on message length
  if (ig?.accessToken) {
    // Initial "reading" delay based on how long the user's message was
    const readDelay = Math.min(messageText.length * 50, 4000) + 1000;
    await sendTypingOn(ig.accountId, ig.accessToken, senderId);
    await sleep(readDelay);

    for (let i = 0; i < parts.length; i++) {
      if (i > 0) {
        // "Typing" delay based on how long this reply part is
        const typeDelay = Math.min(parts[i].length * 40, 5000) + 1500;
        await sendTypingOn(ig.accountId, ig.accessToken, senderId);
        await sleep(typeDelay);
      }
      await sendInstagramText(ig.accountId, ig.accessToken, senderId, parts[i]);
    }

    // Only send booking link when user explicitly confirmed they want it
    const userConfirmed = /\b(yes|yeah|yep|sure|ok|send it|drop it|i'm in|let's go|go ahead|send me|drop me|i want)\b/i.test(messageText);
    if (shouldShowBookingLink && userConfirmed) {
      const link = client.links?.booking?.url || client.links?.vsl?.url || client.links?.payment?.url;
      if (link) {
        await sendTypingOn(ig.accountId, ig.accessToken, senderId);
        await sleep(2000 + Math.random() * 2000);
        await sendInstagramText(ig.accountId, ig.accessToken, senderId, link);
      }
    }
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

    const { reply, intent, shouldShowBookingLink, suggestions } = await handleMessage(client, payload);

    const parts = reply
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
