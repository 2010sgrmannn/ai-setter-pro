import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { buildSystemPrompt } from "./prompt";
import { categorizeMessage, getRandomCasualReply, getRandomProbe } from "./categorize";
import { ClientConfig, WebhookPayload, MessageHistory, ConversationResult } from "./types";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── History management (per client) ──

const HISTORY_DIR = path.resolve(__dirname, "..", "history");
if (!fs.existsSync(HISTORY_DIR)) fs.mkdirSync(HISTORY_DIR, { recursive: true });

function historyPath(clientId: string, subscriberId: string): string {
  const clientDir = path.join(HISTORY_DIR, clientId);
  if (!fs.existsSync(clientDir)) fs.mkdirSync(clientDir, { recursive: true });
  return path.join(clientDir, `${subscriberId}.json`);
}

function loadHistory(clientId: string, subscriberId: string): MessageHistory {
  const file = historyPath(clientId, subscriberId);
  if (fs.existsSync(file)) {
    try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { return []; }
  }
  return [];
}

function saveHistory(clientId: string, subscriberId: string, history: MessageHistory): void {
  fs.writeFileSync(historyPath(clientId, subscriberId), JSON.stringify(history));
}

// ── Probe tracking ──

const testedForIntent = new Set<string>();
const gotRandomVoice = new Set<string>();

function shouldProbe(key: string, messageCount: number): boolean {
  if (messageCount >= 2 && !testedForIntent.has(key)) {
    testedForIntent.add(key);
    return true;
  }
  return false;
}

// ── Voice note strategy ──

function shouldUseVoice(
  subscriberId: string,
  reply: string,
  userMessage: string,
  history: MessageHistory,
  shouldShowBookingLink: boolean
): boolean {
  const replyLower = reply.toLowerCase();
  const msgCount = history.filter((m) => m.role === "assistant").length;
  const replyIsSubstantial = reply.split("|||").length >= 3 || reply.length > 150;

  // 1. Voice when pitching the offer
  const pitchingOffer =
    /\b(private call|1 on 1|one on one|60 minute|your exact situation|break down what|look at your|specific situation|send you the (details|link)|want me to (check|send|drop)|spot open|spots? (left|available|this month)|program|package|session with me)\b/i;
  if (pitchingOffer.test(replyLower)) return true;

  // 2. Voice when closing
  if (shouldShowBookingLink) return true;

  // 3. Voice on first deep empathetic reply
  const sheIsVenting = /\b(hurt|confused|lost|crying|cries|heartbroken|leaving|left me|broke up|cheated|ghosted|begging|desperate|scared|alone|broken|stuck|pain|suffering|overwhelm|exhausted|drained|anxiety|depression)\b/i.test(userMessage);
  if (sheIsVenting && replyIsSubstantial && msgCount <= 3) return true;

  // 4. One random voice note mid-conversation (40% chance, once per subscriber)
  if (
    msgCount >= 4 &&
    msgCount <= 8 &&
    replyIsSubstantial &&
    !gotRandomVoice.has(subscriberId) &&
    Math.random() < 0.4
  ) {
    gotRandomVoice.add(subscriberId);
    return true;
  }

  return false;
}

// ── Intent classification ──

function classifyIntent(msg: string): string {
  const m = msg.toLowerCase();
  if (/\b(yes|yeah|sure|ok|send|book|ready|sign me up|let'?s do|i want|please)\b/i.test(m)) return "ready_to_book";
  if (/\b(how much|price|cost|expensive|afford|money)\b/i.test(m)) return "price_question";
  if (/\b(no thanks|not interested|stop|unsubscribe|leave me)\b/i.test(m)) return "not_interested";
  if (/\b(think about|not sure|maybe|later|need time)\b/i.test(m)) return "needs_time";
  if (/\b(coach|program|offer|work with|help me|session|1.on.1)\b/i.test(m)) return "coaching_inquiry";
  if (/\b(why do|how do|what does|can you explain|question)\b/i.test(m)) return "question";
  if (/\b(hurt|confused|lost|don'?t know|frustrated|sad|crying|broke|alone|scared)\b/i.test(m)) return "venting";
  if (/\b(hi|hey|hello|hii+|yo|sup|what'?s up)\b/i.test(m)) return "greeting";
  if (/\b(thank|amazing|changed|helped|worked|love|grateful)\b/i.test(m)) return "testimonial";
  return "engaged";
}

// ── Main handler ──

export async function handleMessage(
  client: ClientConfig,
  payload: WebhookPayload
): Promise<ConversationResult> {
  const subscriberId = payload.subscriber_id;
  const firstName = payload.first_name || "there";
  const userMessage = (payload.last_input_text || "")
    .replace(/\b(workflow|test)\b/gi, "")
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
    .trim();

  let history = loadHistory(client.id, subscriberId);
  history.push({ role: "user", content: userMessage });

  if (history.length > 30) history = history.slice(-20);

  const category = categorizeMessage(userMessage, history);
  logger.info("Message categorized", { clientId: client.id, subscriberId, category });

  // CASUAL
  if (category === "casual") {
    const casualReply = getRandomCasualReply();
    history.push({ role: "assistant", content: casualReply });
    saveHistory(client.id, subscriberId, history);

    const probeKey = `${client.id}:${subscriberId}`;
    if (shouldProbe(probeKey, history.filter((m) => m.role === "user").length)) {
      return { reply: getRandomProbe(), intent: "casual_probe", shouldShowBookingLink: false, useVoice: false };
    }

    return { reply: casualReply, intent: "casual", shouldShowBookingLink: false, useVoice: false };
  }

  // POTENTIAL or HOT — fire up Claude
  logger.info("Sending to Claude", { clientId: client.id, subscriberId, category });

  try {
    const systemPrompt = buildSystemPrompt(client, firstName);

    const response = await anthropic.messages.create({
      model: config.anthropic.model,
      max_tokens: 150,
      system: systemPrompt,
      messages: history,
    });

    const reply = response.content[0].type === "text"
      ? response.content[0].text
      : "hey sorry can you say that again?";

    history.push({ role: "assistant", content: reply });
    saveHistory(client.id, subscriberId, history);

    // Detect booking signals
    const bookingSignals = /\b(send you the (booking |)link|reserve.*(spot|slot)|book.*(in|call|that)|grab.*(time|slot)|link (right now|below|here))\b/i;
    const sheConfirmed = /\b(yes|yeah|yep|sure|okay|ok|definitely|absolutely|please|i'?d love|i want|let'?s|send it)\b/i;
    const shouldShowBookingLink = bookingSignals.test(reply) || (sheConfirmed.test(userMessage) && history.length >= 4);

    const intent = classifyIntent(userMessage);
    const useVoice = shouldUseVoice(subscriberId, reply, userMessage, history, shouldShowBookingLink);

    logger.info("Claude responded", { clientId: client.id, subscriberId, intent, useVoice, shouldShowBookingLink });

    return { reply, intent, shouldShowBookingLink, useVoice };
  } catch (error: any) {
    logger.error("Anthropic API error", { clientId: client.id, message: error.message });
    throw error;
  }
}

export function clearHistory(clientId: string, subscriberId: string): void {
  const file = historyPath(clientId, subscriberId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}
