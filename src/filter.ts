import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { logger } from "./logger";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── Filter result ──

export interface FilterResult {
  action: "skip" | "classify" | "pass";
  reason?: string;
}

// ── Lead score from Haiku classification ──

export interface LeadScore {
  score: number;       // 1-10
  intent: string;      // "hot_lead" | "warm_lead" | "cold_casual" | "spam"
  reason: string;
}

// ── Tier 1: Instant skip — zero cost, no AI ──

export function instantFilter(text: string, event: any, hasHistory: boolean): FilterResult {
  const t = text.trim();

  // Story replies
  if (event.message?.reply_to?.story) {
    return { action: hasHistory ? "pass" : "skip", reason: "story_reply" };
  }

  // Empty or too short
  if (t.length < 2) return { action: "skip", reason: "too_short" };

  // Pure emoji messages
  const withoutEmoji = t.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\uFE0F]/gu, "").trim();
  if (withoutEmoji.length === 0) {
    return { action: hasHistory ? "pass" : "skip", reason: "pure_emoji" };
  }

  // Media-only (attachments with no meaningful text)
  if (event.message?.attachments?.length && t.length < 5) {
    return { action: hasHistory ? "pass" : "skip", reason: "media_only" };
  }

  // Single reaction words
  const junkPatterns = /^(lol|lmao|lmfao|haha|hahaha|ha|hehe|xd|ok|k|ye|yea|yh|bet|fr|nah|damn|bruh|bro|yo|sup|hey|hi|hello|facts|cap|w|l|real|true|nice|cool|wow|fire|lit|vibes|mood|same|ikr|omg|no way|sheesh|ayo|word|aight|rip|gg|smh|dead|stop|crying|no cap|on god|slay|period|oof|yikes|meh|idk|idc|wya|wyd|nm|ntm|gn|gm)$/i;
  if (junkPatterns.test(t)) {
    return { action: hasHistory ? "pass" : "skip", reason: "reaction_word" };
  }

  // Very short non-questions
  if (t.length <= 3 && !/\?/.test(t)) {
    return { action: hasHistory ? "pass" : "skip", reason: "too_short_no_question" };
  }

  // Spam patterns
  const spamPatterns = /\b(follow me|check my bio|collab\??|dm me on telegram|whatsapp|crypto|nft|forex signal|free money|link in bio|onlyfans|subscribe|giveaway|shoutout|paid promot|boost your (reach|followers|engagement)|increase your followers|feature your|grow your (account|page|following)|promo package|we('d| would) love to (feature|promote)|tag.{0,10}mention.{0,10}highlight|marketing service|social media (service|growth|management)|buy followers|organic growth service)\b/i;
  if (spamPatterns.test(t)) {
    return { action: "skip", reason: "spam" };
  }

  // Multiple URLs = likely spam
  const urlCount = (t.match(/https?:\/\//gi) || []).length;
  if (urlCount >= 2) return { action: "skip", reason: "multi_url_spam" };

  // Borderline messages that need Haiku classification
  // Short but could be meaningful (4-15 chars, not a clear reaction)
  if (t.length <= 15 && !hasHistory) {
    return { action: "classify", reason: "short_ambiguous" };
  }

  return { action: "pass", reason: "clear_message" };
}

// ── Tier 2: Haiku classification — $0.0001 per check ──

export async function classifyWithHaiku(
  text: string,
  audience: string
): Promise<LeadScore> {
  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.classifierModel,
      max_tokens: 60,
      system: `You score Instagram DMs for sales potential. The business helps: ${audience}
Score 1-10: 1-3 = casual/no intent, 4-6 = curious/interested, 7-10 = high intent buyer.
Reply ONLY with JSON: {"score":N,"intent":"hot_lead|warm_lead|cold_casual|spam","reason":"one line"}`,
      messages: [{ role: "user", content: text }],
    });

    const raw = response.content[0].type === "text" ? response.content[0].text : "";
    const parsed = JSON.parse(raw);

    return {
      score: Math.max(1, Math.min(10, parsed.score || 5)),
      intent: parsed.intent || "warm_lead",
      reason: parsed.reason || "classified",
    };
  } catch (err: any) {
    logger.warn("Haiku classification failed, defaulting to warm", { error: err.message });
    return { score: 5, intent: "warm_lead", reason: "classification_failed_default" };
  }
}
