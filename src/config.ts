import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  baseUrl: process.env.BASE_URL || "http://localhost:3001",

  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || "",
    model: "claude-sonnet-4-20250514",
  },

  elevenLabs: {
    apiKey: process.env.ELEVENLABS_API_KEY || "",
    modelId: "eleven_multilingual_v2",
    baseUrl: "https://api.elevenlabs.io/v1",
  },
};
