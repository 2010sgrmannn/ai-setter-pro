import axios from "axios";
import crypto from "crypto";
import { config } from "./config";
import { logger } from "./logger";
import { readJson, writeJson } from "./store";

// ── Lead voice notes → text ──
// Instagram delivers voice messages as audio attachments. We download the
// clip and transcribe it with ElevenLabs STT so the setter (and later the
// AI) can read it. Cached by media hash — never transcribed twice.

function cacheKey(url: string): string[] {
  // IG CDN URLs carry rotating signatures; hash the path portion only
  const path = url.split("?")[0];
  const hash = crypto.createHash("md5").update(path).digest("hex");
  return ["transcripts", hash];
}

export async function transcribeVoiceNote(url: string): Promise<string> {
  if (!url) return "";
  const cached = readJson<string | null>(cacheKey(url), null);
  if (cached !== null) return cached;
  if (!config.elevenLabs.apiKey) return "";

  try {
    const audio = await axios.get(url, { responseType: "arraybuffer", timeout: 30000 });
    const form = new FormData();
    form.append("model_id", "scribe_v1");
    form.append("file", new Blob([audio.data]), "voice-note.mp4");
    const res = await axios.post(`${config.elevenLabs.baseUrl}/speech-to-text`, form, {
      headers: { "xi-api-key": config.elevenLabs.apiKey },
      timeout: 60000,
    });
    const text = (res.data?.text || "").trim();
    writeJson(cacheKey(url), text);
    logger.info("Voice note transcribed", { chars: text.length });
    return text;
  } catch (err: any) {
    logger.warn("Voice note transcription failed", { error: err.response?.data?.detail?.message || err.message });
    return "";
  }
}
