import fs from "fs";
import path from "path";
import axios from "axios";
import { execFile } from "child_process";
import { promisify } from "util";
import { config } from "./config";
import { logger } from "./logger";
import { ClientConfig } from "./types";
import { generateSpeech } from "./elevenlabs";
import { sendInstagramAudio, sendTypingOn, sleep } from "./instagram";
import { logMessageToSupabase } from "./supabase";
import { loadHistory, saveHistory } from "./conversation";

const execFileAsync = promisify(execFile);

// ── Typed message → voice note in the creator's voice ──
// Optional background ambience (café / gym / car / street) mixed under the
// voice with ffmpeg so it sounds recorded in the real world, not a studio.

const AUDIO_DIR = path.resolve(__dirname, "..", "audio");
const AMBIENCE_DIR = path.join(AUDIO_DIR, "ambience");

export const AMBIENCE_PRESETS: Record<string, string> = {
  cafe: "busy coffee shop ambience with quiet chatter, cups clinking, espresso machine in the background, steady room tone",
  gym: "gym ambience with distant clanking weights, low music thump, occasional treadmill hum",
  car: "inside a moving car, steady road noise, faint turn signal click, low engine hum",
  street: "city street ambience, distant traffic, occasional footsteps and birds, light wind",
};

// Generate (once) and cache an ambience bed via ElevenLabs sound generation
async function ensureAmbience(preset: string): Promise<string | null> {
  const prompt = AMBIENCE_PRESETS[preset];
  if (!prompt || !config.elevenLabs.apiKey) return null;
  if (!fs.existsSync(AMBIENCE_DIR)) fs.mkdirSync(AMBIENCE_DIR, { recursive: true });
  const file = path.join(AMBIENCE_DIR, `${preset}.mp3`);
  if (fs.existsSync(file)) return file;

  try {
    const response = await axios.post(
      `${config.elevenLabs.baseUrl}/sound-generation`,
      { text: prompt, duration_seconds: 22, prompt_influence: 0.4 },
      { headers: { "xi-api-key": config.elevenLabs.apiKey }, responseType: "arraybuffer", timeout: 60000 }
    );
    fs.writeFileSync(file, Buffer.from(response.data));
    logger.info("Ambience bed generated", { preset });
    return file;
  } catch (err: any) {
    logger.warn("Ambience generation failed — sending clean voice note", { preset, error: err.message });
    return null;
  }
}

// Mix ambience under the voice track. Falls back to the clean voice on any failure.
// Output is AAC/mp4 — the same container the plain voice-note path already
// sends to Instagram — and always a distinct file from the input.
async function mixAmbience(voicePath: string, ambiencePath: string): Promise<string> {
  const out = voicePath.replace(/\.(mp3|mp4|m4a)$/i, "") + "-amb.mp4";
  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-i", voicePath,
      "-stream_loop", "-1", "-i", ambiencePath,
      "-filter_complex", "[1:a]volume=0.13[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=0",
      "-c:a", "aac", "-b:a", "128k",
      out,
    ], { timeout: 30000 });
    return out;
  } catch (err: any) {
    logger.warn("Ambience mix failed — sending clean voice note", { error: err.message });
    return voicePath;
  }
}

export interface VoiceNoteOptions {
  ambience?: string; // "none" | cafe | gym | car | street
  stability?: number;
  similarityBoost?: number;
  style?: number;
}

// Generate a voice note file; returns a URL served from /audio
export async function generateVoiceNote(
  client: ClientConfig,
  text: string,
  opts: VoiceNoteOptions = {}
): Promise<{ url: string; file: string }> {
  if (!client.voice?.elevenLabsVoiceId) throw new Error("This client has no voice configured (voice.elevenLabsVoiceId)");
  if (!config.elevenLabs.apiKey) throw new Error("ELEVENLABS_API_KEY is not set on the server");

  let audioPath = await generateSpeech(text, client.voice.elevenLabsVoiceId, {
    stability: opts.stability ?? client.voice.stability,
    similarityBoost: opts.similarityBoost ?? client.voice.similarityBoost,
    style: opts.style ?? client.voice.style,
  });

  if (opts.ambience && opts.ambience !== "none") {
    const bed = await ensureAmbience(opts.ambience);
    if (bed) audioPath = await mixAmbience(audioPath, bed);
  }

  return { url: `${config.baseUrl}/audio/${path.basename(audioPath)}`, file: audioPath };
}

// Type a message, click a button — the lead gets a voice note in your voice.
export async function sendVoiceNote(
  client: ClientConfig,
  subscriberId: string,
  text: string,
  opts: VoiceNoteOptions = {}
): Promise<{ url: string }> {
  if (!client.instagram?.accessToken) throw new Error("This client has no Instagram credentials");
  const { url } = await generateVoiceNote(client, text, opts);
  const ig = client.instagram;

  await sendTypingOn(ig.accountId, ig.accessToken, subscriberId);
  await sleep(1500 + Math.random() * 2000);
  await sendInstagramAudio(ig.accountId, ig.accessToken, subscriberId, url);

  // Log it like a manual reply so the thread and analytics stay honest
  const history = loadHistory(client.id, subscriberId);
  history.push({ role: "assistant", content: `[voice note] ${text}` });
  saveHistory(client.id, subscriberId, history);
  await logMessageToSupabase(client.id, subscriberId, `[voice note] ${text}`, "assistant_manual");

  logger.info("Voice note sent from dashboard", { clientId: client.id, subscriberId, ambience: opts.ambience || "none" });
  return { url };
}
