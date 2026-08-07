import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";
import { config } from "./config";
import { logger } from "./logger";
import { readJson, writeJson } from "./store";
import { ClientConfig, MessageHistory } from "./types";
import { getVoiceProfile } from "./copilot";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── Live RU↔EN translation for human setters ──
// Russian-speaking setters run English conversations: every bubble gets a
// cached Russian sub-line, and the composer accepts Russian that gets
// translated + rewritten into the client's voice before it's sent.

export type Direction = "en2ru" | "ru2en";

function cacheKey(direction: Direction, text: string): string[] {
  const hash = crypto.createHash("md5").update(`${direction}:${text}`).digest("hex");
  return ["translations", hash.slice(0, 2), hash];
}

// Batch-translate with a permanent cache — a message is never billed twice.
export async function translateBatch(texts: string[], direction: Direction): Promise<string[]> {
  const results: (string | null)[] = texts.map((t) => {
    const trimmed = (t || "").trim();
    if (!trimmed) return "";
    return readJson<string | null>(cacheKey(direction, trimmed), null);
  });

  const missing: { index: number; text: string }[] = [];
  results.forEach((r, i) => { if (r === null) missing.push({ index: i, text: texts[i].trim() }); });

  // Long real-world threads overflow a single call — translate in chunks,
  // in parallel, and never let one bad chunk blank the whole thread.
  const CHUNK = 10;
  const chunks: { index: number; text: string }[][] = [];
  for (let i = 0; i < missing.length; i += CHUNK) chunks.push(missing.slice(i, i + CHUNK));
  const target = direction === "en2ru" ? "Russian" : "English";

  await Promise.all(chunks.map(async (chunk) => {
    try {
      const response = await anthropic.messages.create({
        model: config.anthropic.classifierModel,
        max_tokens: 300 + chunk.length * 200,
        system: `You translate Instagram DM messages to ${target}. Keep the casual DM register — slang stays slang, lowercase stays lowercase, don't formalize. Preserve meaning exactly. Keep markers like [voice note] or [image] as-is.
Input is a JSON array of strings. Reply ONLY with a JSON array of the translations, same length, same order.`,
        messages: [{ role: "user", content: JSON.stringify(chunk.map((m) => m.text)) }],
      });
      const raw = response.content[0].type === "text" ? response.content[0].text : "[]";
      const translated = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1));
      chunk.forEach((m, j) => {
        const t = typeof translated[j] === "string" && translated[j] ? translated[j] : "";
        if (t) { results[m.index] = t; writeJson(cacheKey(direction, m.text), t); }
        else results[m.index] = "";
      });
    } catch (err: any) {
      logger.warn("Translation chunk failed", { error: err.message, count: chunk.length });
      chunk.forEach((m) => { results[m.index] = ""; });
    }
  }));

  return results.map((r) => r || "");
}

// Fast preview while the setter is typing (Haiku, no voice fitting).
export async function translatePreview(textRu: string): Promise<string> {
  const [english] = await translateBatch([textRu], "ru2en");
  return english;
}

// The send pipeline: translate + rewrite into the client's voice + sanity
// check, in ONE model call. Auto-fixes tone silently (per the chosen flow).
export async function voiceFitTranslate(
  client: ClientConfig,
  history: MessageHistory,
  textRu: string
): Promise<{ english: string; adjusted: boolean; note: string }> {
  const recent = history.slice(-8).map((m) => `${m.role === "user" ? "Lead" : "Setter"}: ${m.content}`).join("\n");
  const profile = getVoiceProfile(client.id);
  const response = await anthropic.messages.create({
    model: config.anthropic.model,
    max_tokens: 250,
    thinking: { type: "disabled" },
    system: `A Russian-speaking setter works Instagram DMs for ${client.name} (${client.brand}). Personality: ${client.personality}
${profile ? `Signature style: ${profile.notes}. Phrases they use: ${profile.phrases.slice(0, 5).join(" | ")}. ${profile.emojiStyle && profile.emojiStyle !== "none" ? `Emoji style: ${profile.emojiStyle}.` : "No emojis."}` : ""}
${client.hardRules?.length ? `HARD RULES — never violate: ${client.hardRules.join(" · ")}` : ""}
The setter wrote a message in Russian. Produce the English message that should actually be sent:
1. Translate faithfully — same meaning, same intent.
2. Rewrite into ${client.name}'s exact texting voice (casual DM style, lowercase, no commas, short).
3. If the message would break a hard rule, fix it minimally while keeping the setter's intent.
Reply ONLY with JSON: {"english":"the final message to send","adjusted":true|false,"note":"one short sentence on what you changed, or empty"}`,
    messages: [{
      role: "user",
      content: `Recent conversation:\n${recent || "(start of conversation)"}\n\nSetter's Russian message:\n${textRu}`,
    }],
  });
  const raw = response.content[0].type === "text" ? response.content[0].text : "";
  try {
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (!parsed.english) throw new Error("empty");
    logger.info("Voice-fit translation", { clientId: client.id, adjusted: !!parsed.adjusted });
    return { english: parsed.english, adjusted: !!parsed.adjusted, note: parsed.note || "" };
  } catch {
    // Fall back to a plain translation rather than blocking the send
    const english = await translatePreview(textRu);
    return { english: english || textRu, adjusted: false, note: "plain translation (voice fit unavailable)" };
  }
}
