import express from "express";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { loadClient, reloadClient, listClients } from "./clients";
import { handleMessage, clearHistory } from "./conversation";
import { generateSpeech, cleanupAudio } from "./elevenlabs";
import { sendInstagramAudio } from "./instagram";
import { WebhookPayload } from "./types";

const app = express();
app.use(express.json());

// Serve generated audio files
app.use("/audio", express.static(path.resolve(__dirname, "..", "audio")));

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok", clients: listClients(), timestamp: new Date().toISOString() });
});

// Main webhook — one per client
// ManyChat External Request URL: https://your-domain.com/webhook/clientId
app.post("/webhook/:clientId", async (req, res) => {
  const startTime = Date.now();
  const clientId = req.params.clientId;

  try {
    const client = loadClient(clientId);
    if (!client) {
      logger.error("Unknown client", { clientId });
      res.status(404).json({ error: "Unknown client" });
      return;
    }

    const payload = req.body as WebhookPayload;
    logger.info("Webhook received", {
      clientId,
      subscriberId: payload.subscriber_id,
      message: payload.last_input_text,
    });

    const { reply, intent, shouldShowBookingLink, useVoice } = await handleMessage(client, payload);

    // Send voice note via Instagram Graph API if needed
    if (useVoice && payload.ig_scoped_id && client.instagram.accessToken) {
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
          payload.ig_scoped_id,
          audioUrl
        );
        logger.info("Voice note sent", { clientId, subscriberId: payload.subscriber_id });
      } catch (err) {
        logger.error("Voice note failed", { clientId, error: (err as Error).message });
      }
    }

    // Split reply for ManyChat text messages
    const parts = reply
      .split("|||")
      .map((s) => s.replace(/\n/g, " ").replace(/[—–-]/g, "").trim())
      .filter(Boolean);

    const response = {
      reply_1: parts[0] || "",
      reply_2: parts[1] || "__skip__",
      reply_3: parts[2] || "__skip__",
      reply_4: parts[3] || "__skip__",
      reply_5: parts[4] || "__skip__",
      intent,
      show_booking: shouldShowBookingLink,
    };

    logger.info("Response sent", { clientId, intent, useVoice, duration: Date.now() - startTime });
    res.json(response);
  } catch (error: any) {
    logger.error("Webhook error", { clientId, error: error.message });
    res.json({
      reply_1: "hey give me one sec, something glitched. try sending that again!",
      reply_2: "__skip__",
      reply_3: "__skip__",
      reply_4: "__skip__",
      reply_5: "__skip__",
      intent: "error",
      show_booking: false,
    });
  }
});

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

app.listen(config.port, () => {
  logger.info(`AI Setter Pro running on port ${config.port}`);
  logger.info(`Clients: ${listClients().join(", ") || "none"}`);
  logger.info(`Webhook pattern: POST ${config.baseUrl}/webhook/:clientId`);
});

export default app;
