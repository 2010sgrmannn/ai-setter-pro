import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { buildSystemPrompt } from "./prompt";
import { fetchIgProfile, IgProfile, extractRealName, detectCountry } from "./instagram";
import { upsertConversation, logEvent } from "./supabase";
import { detectPhase, ConversationPhase } from "./phase";
import { deriveStage, advanceStage } from "./stage";
import { getConvoMeta, updateConvoMeta } from "./convo-meta";
import { applyAutoTag } from "./tags";
import { assignVariants, buildExperimentInstructions } from "./experiments";
import { ClientConfig, WebhookPayload, MessageHistory, ConversationResult } from "./types";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── History ──

const HISTORY_DIR = path.resolve(__dirname, "..", "history");
if (!fs.existsSync(HISTORY_DIR)) fs.mkdirSync(HISTORY_DIR, { recursive: true });

function historyPath(clientId: string, subscriberId: string): string {
  const dir = path.join(HISTORY_DIR, clientId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${subscriberId}.json`);
}

export function loadHistory(clientId: string, subscriberId: string): MessageHistory {
  const file = historyPath(clientId, subscriberId);
  if (fs.existsSync(file)) {
    try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { return []; }
  }
  return [];
}

export function saveHistory(clientId: string, subscriberId: string, history: MessageHistory): void {
  fs.writeFileSync(historyPath(clientId, subscriberId), JSON.stringify(history));
}

// ── Voice strategy ──

const gotRandomVoice = new Set<string>();

function shouldUseVoice(
  subscriberId: string,
  reply: string,
  userMessage: string,
  history: MessageHistory,
  shouldShowLink: boolean
): boolean {
  const r = reply.toLowerCase();
  const msgCount = history.filter((m) => m.role === "assistant").length;
  const substantial = reply.split("|||").length >= 3 || reply.length > 150;

  // Voice when pitching the offer
  if (/\b(private (call|group|coaching)|1 on 1|your exact situation|send you the (details|link)|want me to (check|send|drop)|spot(s?) (open|left|available)|recorded a (short|quick|plain) video|drop you the link)\b/i.test(r)) return true;

  // Voice when closing
  if (shouldShowLink) return true;

  // Voice on first deep empathetic reply
  const emotional = /\b(hurt|confused|lost|crying|cries|heartbroken|leaving|broke up|cheated|ghosted|begging|desperate|scared|alone|broken|stuck|pain|suffering|overwhelm|exhausted|drained|anxiety|frustrated)\b/i.test(userMessage);
  if (emotional && substantial && msgCount <= 3) return true;

  // One random voice mid-convo (40% chance, once per subscriber)
  if (msgCount >= 4 && msgCount <= 8 && substantial && !gotRandomVoice.has(subscriberId) && Math.random() < 0.4) {
    gotRandomVoice.add(subscriberId);
    return true;
  }

  return false;
}

// ── Main handler ──

export async function handleMessage(
  client: ClientConfig,
  payload: WebhookPayload,
  options?: { phaseOverride?: ConversationPhase; leadScore?: number }
): Promise<ConversationResult> {
  const subscriberId = payload.subscriber_id;
  const firstName = payload.first_name || "there";
  const userMessage = (payload.last_input_text || "").trim();

  let history = loadHistory(client.id, subscriberId);
  history.push({ role: "user", content: userMessage });
  if (history.length > 30) history = history.slice(-20);

  logger.info("Processing message", { clientId: client.id, subscriberId, msgCount: history.length });

  try {
    // Fetch their IG profile for personalization (best-effort, cached)
    let profile: IgProfile | null = null;
    if (client.instagram?.accessToken && !subscriberId.startsWith("demo_")) {
      profile = await fetchIgProfile(subscriberId, client.instagram.accessToken);
    }

    // Detect conversation phase (or use override from scoring)
    const phase = options?.phaseOverride || detectPhase(history, userMessage);

    // A/B experiments — assign this lead to running variants (skip demo sessions
    // so playground chats never pollute experiment stats)
    const isDemo = subscriberId.startsWith("demo_");
    const variantAssignments = isDemo ? [] : assignVariants(client.id, subscriberId);

    const systemPrompt = buildSystemPrompt(client, firstName, phase, profile, {
      experimentInstructions: buildExperimentInstructions(variantAssignments),
    });

    const response = await anthropic.messages.create({
      model: config.anthropic.model,
      max_tokens: 200,
      // Sonnet 5 thinks by default and max_tokens caps thinking + text —
      // a 200-token budget would be all thinking and no reply
      thinking: { type: "disabled" },
      system: systemPrompt,
      messages: history,
    });

    let rawReply = response.content[0].type === "text"
      ? response.content[0].text
      : "hey sorry can you say that again?";

    // Parse suggestions from the reply
    let suggestions: string[] = [];
    const sugMatch = rawReply.match(/\[SUGGESTIONS\]\s*(.+)$/im);
    if (sugMatch) {
      suggestions = sugMatch[1].split("|").map((s) => s.trim()).filter(Boolean).slice(0, 3);
      rawReply = rawReply.replace(/\[SUGGESTIONS\].*$/im, "").trim();
    }

    const reply = rawReply;
    history.push({ role: "assistant", content: reply });
    saveHistory(client.id, subscriberId, history);

    // Detect if AI is directing them to a link
    // Only triggers when the AI explicitly offers to send something
    const linkSignals = /\b(send you the (link|details|video)|drop you the link|here'?s the link|want me to send|want me to drop|i'?ll send (it|the link|that) over)\b/i;
    // User must explicitly ask for the link or confirm they want it
    const theyConfirmed = /\b(send it|send me|drop it|drop me|i'?m in|sign me up|let'?s do it|let'?s go|book me|send the link|send that over|yeah send)\b/i;
    // Both conditions: AI offered the link AND user confirmed, AND we're deep enough in convo
    const shouldShowBookingLink = (linkSignals.test(reply) && history.length >= 8) || (theyConfirmed.test(userMessage) && history.length >= 8);

    const useVoice = client.voice
      ? shouldUseVoice(subscriberId, reply, userMessage, history, shouldShowBookingLink)
      : false;

    const intent = classifyIntent(userMessage);

    logger.info("Reply generated", { clientId: client.id, subscriberId, intent, useVoice, shouldShowBookingLink });

    // ── Funnel stage + tags (7-stage flow tracking) ──
    if (!isDemo) {
      const meta = getConvoMeta(client.id, subscriberId);
      const rawStage = deriveStage({
        phase,
        userMessage,
        history,
        bookingLinkSent: shouldShowBookingLink,
        bookedConfirmed: shouldShowBookingLink,
      });
      const stage = advanceStage(meta.stage, rawStage);
      updateConvoMeta(client.id, subscriberId, {
        stage,
        ...(stage === "booked" && !meta.bookedAt ? { bookedAt: new Date().toISOString() } : {}),
      });

      // Intent can only warm a lead up, never cool it down
      const intentScore = intent === "ready" ? 10 : intent === "price" ? 8 : intent === "inquiry" ? 7 : 5;
      applyAutoTag(client.id, subscriberId, intentScore, { onlyUpgrade: true });
    }

    // ── Log to Supabase (non-blocking) ──
    const outcome = shouldShowBookingLink ? "booked" : intent === "not_interested" ? "not_interested" : "active";

    upsertConversation({
      clientId: client.id,
      subscriberId,
      igUsername: profile?.username,
      igName: profile?.name ? extractRealName(profile.name) : undefined,
      country: profile?.biography ? detectCountry(profile.biography) : undefined,
      messages: history,
      messageCount: history.length,
      outcome,
      phase,
      leadScore: options?.leadScore ?? (intent === "ready" ? 10 : intent === "inquiry" ? 7 : intent === "price" ? 8 : intent === "emotional" ? 5 : 3),
    }).then((convId) => {
      if (convId) {
        logEvent(convId, "message_processed", phase, history.length, { intent, useVoice, shouldShowBookingLink });
        if (shouldShowBookingLink) logEvent(convId, "booking_link_shown", phase, history.length);
        if (useVoice) logEvent(convId, "voice_note_sent", phase, history.length);
      }
    }).catch(() => {}); // never block on analytics

    return { reply, intent, shouldShowBookingLink, useVoice, suggestions };
  } catch (error: any) {
    logger.error("AI error", { clientId: client.id, message: error.message });
    throw error;
  }
}

function classifyIntent(msg: string): string {
  const m = msg.toLowerCase();
  if (/\b(yes|yeah|sure|ok|send|book|ready|sign me up|i'?m in|let'?s do|i want|please)\b/i.test(m)) return "ready";
  if (/\b(how much|price|cost|expensive|afford|money|investment)\b/i.test(m)) return "price";
  if (/\b(no thanks|not interested|stop|unsubscribe|leave me|nah|pass)\b/i.test(m)) return "not_interested";
  if (/\b(think about|not sure|maybe|later|need time|let me)\b/i.test(m)) return "needs_time";
  if (/\b(coach|program|offer|work with|help me|session|1.on.1|group|mastermind)\b/i.test(m)) return "inquiry";
  if (/\b(hurt|confused|lost|frustrated|sad|crying|broke|alone|scared|stuck|overwhelm)\b/i.test(m)) return "emotional";
  if (/\b(hi|hey|hello|yo|sup|what'?s up)\b/i.test(m)) return "greeting";
  if (/\b(thank|amazing|changed|helped|worked|love|grateful)\b/i.test(m)) return "positive";
  return "engaged";
}

export function conversationHasHistory(clientId: string, subscriberId: string): boolean {
  return loadHistory(clientId, subscriberId).length > 0;
}

export function clearHistory(clientId: string, subscriberId: string): void {
  const file = historyPath(clientId, subscriberId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

// ── Cheap Haiku acknowledgment for low-score returning users ──

export async function generateHaikuAck(
  client: ClientConfig,
  userMessage: string
): Promise<string> {
  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.classifierModel,
      max_tokens: 30,
      system: `You are ${client.name}. Reply to this casual message with 2-5 words. Keep it natural like texting a friend. Lowercase, no emoji, no commas.`,
      messages: [{ role: "user", content: userMessage }],
    });

    return response.content[0].type === "text"
      ? response.content[0].text
      : "haha for sure";
  } catch {
    return "haha for sure";
  }
}
