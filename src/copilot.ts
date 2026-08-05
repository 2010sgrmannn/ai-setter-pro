import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { logger } from "./logger";
import { ClientConfig, MessageHistory } from "./types";
import { updateConvoMeta } from "./convo-meta";
import { readJson, writeJson } from "./store";
import { supabase } from "./supabase";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── Structured AI conversation summary ──
// Pain point, budget, goal, objection — instant context, zero scrolling.

export interface ConvoInsights {
  summary: string;
  painPoint: string;
  budget: string;
  goal: string;
  objection: string;
}

export async function summarizeConversation(
  client: ClientConfig,
  subscriberId: string,
  history: MessageHistory
): Promise<ConvoInsights> {
  const transcript = history.slice(-40).map((m) => `${m.role === "user" ? "Lead" : "Setter"}: ${m.content}`).join("\n");
  const fallback: ConvoInsights = { summary: "Not enough conversation to summarize yet.", painPoint: "-", budget: "-", goal: "-", objection: "-" };
  if (!transcript) return fallback;

  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.classifierModel,
      max_tokens: 250,
      system: `You analyze Instagram sales DM conversations for ${client.name} (${client.brand}).
Reply ONLY with JSON: {"summary":"1-2 plain sentences on who they are + where the deal stands + next move","painPoint":"their core problem or '-'","budget":"anything known about budget/revenue or '-'","goal":"what they want or '-'","objection":"their main hesitation or '-'"}`,
      messages: [{ role: "user", content: transcript }],
    });
    const raw = response.content[0].type === "text" ? response.content[0].text : "";
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    const insights: ConvoInsights = {
      summary: parsed.summary || fallback.summary,
      painPoint: parsed.painPoint || "-",
      budget: parsed.budget || "-",
      goal: parsed.goal || "-",
      objection: parsed.objection || "-",
    };
    updateConvoMeta(client.id, subscriberId, { summary: insights.summary, insights, summaryAt: new Date().toISOString() } as any);
    return insights;
  } catch (err: any) {
    logger.warn("Summarize failed", { error: err.message });
    return fallback;
  }
}

// ── Three smart replies, one click to send ──

export async function suggestReplies(
  client: ClientConfig,
  history: MessageHistory,
  instruction?: string
): Promise<string[]> {
  const recent = history.slice(-12).map((m) => `${m.role === "user" ? "Lead" : "Setter"}: ${m.content}`).join("\n");
  const profile = getVoiceProfile(client.id);
  const response = await anthropic.messages.create({
    model: config.anthropic.model,
    max_tokens: 300,
    thinking: { type: "disabled" },
    system: `You draft replies for ${client.name} (${client.brand}) to send in Instagram DMs. Personality: ${client.personality}
${profile ? `Their signature style: ${profile.notes}. Phrases they actually use: ${profile.phrases.slice(0, 5).join(" | ")}` : ""}
Write 3 DIFFERENT strong next replies: one direct, one curious/question-led, one that pushes toward the booking. Casual DM style. No commas. Lowercase. Max 2 short sentences each.
Reply ONLY with JSON: {"suggestions":["...","...","..."]}`,
    messages: [{
      role: "user",
      content: `Conversation:\n${recent || "(no messages yet — this would be the opener)"}\n\n${instruction ? `Steering from the setter: ${instruction}` : ""}`,
    }],
  });
  const raw = response.content[0].type === "text" ? response.content[0].text : "";
  try {
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    return (parsed.suggestions || []).slice(0, 3);
  } catch {
    return raw ? [raw.trim()] : [];
  }
}

// ── Creator voice profile ──
// Analyze how the creator actually types — signature phrases, slang, emoji
// style — and inject it into every prompt so the AI sounds like them.

export interface VoiceProfile {
  phrases: string[];
  slang: string[];
  emojiStyle: string;
  notes: string;
  analyzedAt: string;
  sampleCount: number;
}

export function getVoiceProfile(clientId: string): VoiceProfile | null {
  return readJson<VoiceProfile | null>(["settings", clientId, "voice-profile"], null);
}

export async function analyzeVoiceProfile(
  client: ClientConfig,
  pastedSamples?: string
): Promise<VoiceProfile> {
  let samples: string[] = [];
  if (pastedSamples?.trim()) {
    samples = pastedSamples.split("\n").map((s) => s.trim()).filter(Boolean);
  } else if (supabase) {
    // Pull the creator's own manual replies from logged conversations
    const { data } = await supabase
      .from("conversations")
      .select("messages")
      .eq("client_id", client.id)
      .limit(50);
    for (const row of data || []) {
      for (const m of row.messages || []) {
        if (m.role === "assistant" && m.manual) samples.push(m.content);
      }
    }
  }
  if (!samples.length) throw new Error("No message samples found — paste some example DMs you've sent");

  const response = await anthropic.messages.create({
    model: config.anthropic.model,
    max_tokens: 400,
    thinking: { type: "disabled" },
    system: `You analyze how a creator writes Instagram DMs and extract their signature style so an AI can match it.
Reply ONLY with JSON: {"phrases":["signature phrases they repeat"],"slang":["slang/abbreviations they use"],"emojiStyle":"none | light | heavy + which ones","notes":"2-3 sentences describing the voice: rhythm, energy, quirks"}`,
    messages: [{ role: "user", content: `Their real messages:\n${samples.slice(0, 80).join("\n")}` }],
  });
  const raw = response.content[0].type === "text" ? response.content[0].text : "";
  const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
  const profile: VoiceProfile = {
    phrases: parsed.phrases || [],
    slang: parsed.slang || [],
    emojiStyle: parsed.emojiStyle || "none",
    notes: parsed.notes || "",
    analyzedAt: new Date().toISOString(),
    sampleCount: samples.length,
  };
  writeJson(["settings", client.id, "voice-profile"], profile);
  logger.info("Voice profile analyzed", { clientId: client.id, samples: samples.length });
  return profile;
}

// ── Contact info capture ──

export function extractContactInfo(text: string): { email?: string; phone?: string } {
  const email = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0];
  const phone = text.match(/\+?\d[\d\s().-]{7,}\d/)?.[0]?.replace(/\s+/g, " ").trim();
  return { ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
}
