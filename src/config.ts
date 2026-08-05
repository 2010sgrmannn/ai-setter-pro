import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  baseUrl: process.env.BASE_URL || "http://localhost:3001",

  // Shared across all clients
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || "",
    // claude-sonnet-4-20250514 was retired June 2026 — requests 404
    model: "claude-sonnet-5",
    classifierModel: "claude-haiku-4-5-20251001",
  },

  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY || "",
    modelId: "eleven_multilingual_v2",
    baseUrl: "https://api.elevenlabs.io/v1",
  },

  // Meta webhook verification token (you choose this, must match what you set in Meta)
  webhookVerifyToken: process.env.WEBHOOK_VERIFY_TOKEN || "ai-setter-pro-verify",
};
