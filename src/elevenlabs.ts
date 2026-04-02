import axios from "axios";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { v4 as uuid } from "uuid";
import { config } from "./config";
import { logger } from "./logger";

const execFileAsync = promisify(execFile);

const AUDIO_DIR = path.resolve(__dirname, "..", "audio");
if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });

async function convertMp3ToMp4(mp3Path: string, mp4Path: string): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y", "-i", mp3Path, "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", mp4Path,
  ]);
  fs.unlinkSync(mp3Path);
}

export async function generateSpeech(
  text: string,
  voiceId: string,
  voiceSettings: { stability: number; similarityBoost: number; style: number }
): Promise<string> {
  const id = uuid();
  const mp3Path = path.join(AUDIO_DIR, `${id}.mp3`);
  const mp4Path = path.join(AUDIO_DIR, `${id}.mp4`);

  logger.info("Generating speech", { textLength: text.length, voiceId });

  try {
    const response = await axios.post(
      `${config.elevenLabs.baseUrl}/text-to-speech/${voiceId}`,
      {
        text,
        model_id: config.elevenLabs.modelId,
        voice_settings: {
          stability: voiceSettings.stability,
          similarity_boost: voiceSettings.similarityBoost,
          style: voiceSettings.style,
          use_speaker_boost: true,
        },
      },
      {
        headers: {
          "xi-api-key": config.elevenLabs.apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        responseType: "arraybuffer",
        timeout: 30000,
      }
    );

    fs.writeFileSync(mp3Path, Buffer.from(response.data));
    await convertMp3ToMp4(mp3Path, mp4Path);
    logger.info("Speech generated (MP4)", { filePath: mp4Path });
    return mp4Path;
  } catch (error: any) {
    if (error.response?.status === 429) {
      logger.warn("ElevenLabs rate limit, retrying in 2s");
      await new Promise((r) => setTimeout(r, 2000));
      return generateSpeech(text, voiceId, voiceSettings);
    }
    throw new Error(`ElevenLabs TTS failed: ${error.message}`);
  }
}

export function cleanupAudio(): void {
  const now = Date.now();
  const files = fs.readdirSync(AUDIO_DIR);
  for (const file of files) {
    const fp = path.join(AUDIO_DIR, file);
    const stat = fs.statSync(fp);
    if (now - stat.mtimeMs > 3600000) {
      fs.unlinkSync(fp);
    }
  }
}
