import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { logger } from "./logger";
import { loadClient, listClients } from "./clients";
import { sendInstagramText, sendTypingOn, sleep } from "./instagram";
import { getGhostedConversations, scheduleFollowUp, getDueFollowUps, markFollowUpSent, markOutcome, logEvent, supabase } from "./supabase";
import { RateLimiter } from "./rate-limiter";
import { readJson, writeJson } from "./store";
import { isObserveMode } from "./observe";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });
const rateLimiter = new RateLimiter();

// ── Auto follow-up switch (per client, off by default) ──
// Follow-ups only fire for clients that explicitly turned them on from the
// dashboard — this is what un-disables the sequence safely.

export function isAutoFollowUpEnabled(clientId: string): boolean {
  return readJson<boolean>(["settings", clientId, "auto-followups"], false);
}

export function setAutoFollowUp(clientId: string, enabled: boolean): boolean {
  writeJson(["settings", clientId, "auto-followups"], enabled);
  logger.info("Auto follow-ups toggled", { clientId, enabled });
  return enabled;
}

// ── Dashboard board: ghosted candidates + follow-up history ──

export async function getFollowUpBoard(clientId: string): Promise<{
  auto: boolean;
  supabase: boolean;
  ghosted: any[];
  followUps: any[];
}> {
  const auto = isAutoFollowUpEnabled(clientId);
  if (!supabase) return { auto, supabase: false, ghosted: [], followUps: [] };

  const ghostedAll = await getGhostedConversations(24);
  const ghosted = ghostedAll
    .filter((c) => c.client_id === clientId)
    .map((c) => ({
      subscriberId: c.subscriber_id,
      igName: c.ig_name || c.ig_username || null,
      messageCount: c.message_count,
      lastMessageAt: c.last_message_at,
      stage: c.stage || null,
    }));

  const { data: followUps } = await supabase
    .from("follow_ups")
    .select("subscriber_id, follow_up_number, status, message, scheduled_at, sent_at")
    .eq("client_id", clientId)
    .order("scheduled_at", { ascending: false })
    .limit(50);

  return { auto, supabase: true, ghosted, followUps: followUps || [] };
}

// ── Send one follow-up immediately (dashboard "send now") ──

export async function sendFollowUpNow(
  clientId: string,
  subscriberId: string
): Promise<{ sent: boolean; message?: string; error?: string }> {
  const client = loadClient(clientId);
  if (!client) return { sent: false, error: "Unknown client" };
  if (!client.instagram?.accessToken) return { sent: false, error: "This client has no Instagram credentials" };

  let conversationId: string | null = null;
  let priorCount = 0;
  if (supabase) {
    const { data } = await supabase
      .from("conversations")
      .select("id")
      .eq("client_id", clientId)
      .eq("subscriber_id", subscriberId)
      .order("message_count", { ascending: false })
      .limit(1);
    conversationId = data?.[0]?.id || null;
    if (conversationId) priorCount = await getFollowUpCount(conversationId);
  }

  const message = await generateFollowUpMessage(client.name, client.personality, Math.min(priorCount + 1, 3));
  const ig = client.instagram;

  await sendTypingOn(ig.accountId, ig.accessToken, subscriberId);
  await sleep(2000 + Math.random() * 3000);
  await sendInstagramText(ig.accountId, ig.accessToken, subscriberId, message);
  rateLimiter.recordSent(clientId);

  if (supabase && conversationId) {
    await supabase.from("follow_ups").insert({
      conversation_id: conversationId,
      client_id: clientId,
      subscriber_id: subscriberId,
      follow_up_number: priorCount + 1,
      scheduled_at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      message,
      status: "sent",
    });
    await logEvent(conversationId, "follow_up_sent", undefined, priorCount + 1, { message, manual: true });
  }

  logger.info("Manual follow-up sent", { clientId, subscriberId, number: priorCount + 1 });
  return { sent: true, message };
}

// ── Custom reminder: "follow up with this lead in N days" ──
// Rides the existing pending-queue pipeline, so it sends on time even if
// auto-detection is off — scheduling it IS the consent.

export async function scheduleCustomFollowUp(
  clientId: string,
  subscriberId: string,
  days: number,
  message?: string
): Promise<{ scheduled: boolean; scheduledAt?: string; message?: string; error?: string }> {
  if (!supabase) return { scheduled: false, error: "Reminders need Supabase configured" };
  const client = loadClient(clientId);
  if (!client) return { scheduled: false, error: "Unknown client" };

  const { data } = await supabase
    .from("conversations")
    .select("id")
    .eq("client_id", clientId)
    .eq("subscriber_id", subscriberId)
    .order("message_count", { ascending: false })
    .limit(1);
  const conversationId = data?.[0]?.id;
  if (!conversationId) return { scheduled: false, error: "No logged conversation for this lead yet" };

  const text = message?.trim() || await generateFollowUpMessage(client.name, client.personality, 1);
  const scheduledAt = new Date(Date.now() + Math.max(1, days) * 24 * 3600e3);
  await scheduleFollowUp(conversationId, clientId, subscriberId, 1, scheduledAt, text);
  logger.info("Custom follow-up scheduled", { clientId, subscriberId, days });
  return { scheduled: true, scheduledAt: scheduledAt.toISOString(), message: text };
}

// ── Generate a natural follow-up message using Haiku ──

async function generateFollowUpMessage(
  clientName: string,
  personality: string,
  followUpNumber: number
): Promise<string> {
  const stage = followUpNumber === 1
    ? "casual check-in. just following up on the convo"
    : followUpNumber === 2
    ? "value drop. mention you thought of something that could help them"
    : "final gentle touch. no pressure just making sure they saw your message";

  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.classifierModel,
      max_tokens: 60,
      system: `You are ${clientName}. ${personality}. Write a 1-2 sentence follow-up DM. Style: ${stage}. Lowercase, no commas, no emoji. Sound natural like texting a friend.`,
      messages: [{ role: "user", content: "generate follow-up message" }],
    });
    return response.content[0].type === "text" ? response.content[0].text : "hey just checking in on our convo";
  } catch {
    const defaults = [
      "hey just wanted to follow up on our convo",
      "btw I was thinking about what you said and had an idea for you",
      "no pressure at all just wanted to make sure you saw my last message",
    ];
    return defaults[followUpNumber - 1] || defaults[0];
  }
}

// ── Get how many follow-ups have been sent for a conversation ──

async function getFollowUpCount(conversationId: string): Promise<number> {
  if (!supabase) return 0;
  try {
    const { data } = await supabase
      .from("follow_ups")
      .select("id")
      .eq("conversation_id", conversationId)
      .in("status", ["sent", "pending"]);
    return data?.length || 0;
  } catch {
    return 0;
  }
}

// ── Detect ghosted convos and schedule follow-ups ──

export async function detectAndScheduleFollowUps(): Promise<void> {
  if (!supabase) return;

  try {
    const ghosted = await getGhostedConversations(24);
    if (!ghosted.length) return;

    logger.info("Checking ghosted conversations", { count: ghosted.length });

    for (const convo of ghosted) {
      // Only clients that opted in from the dashboard get auto follow-ups
      if (!isAutoFollowUpEnabled(convo.client_id)) continue;
      if (isObserveMode(convo.client_id)) continue;

      // Skip if AI never replied in this conversation — it's coach-handled
      const msgs = convo.messages || [];
      const aiReplied = msgs.some((m: any) => m.role === "assistant" && !m.manual);
      if (!aiReplied) {
        logger.info("Skip follow-up — AI never replied (coach-handled convo)", {
          clientId: convo.client_id,
          subscriberId: convo.subscriber_id,
        });
        continue;
      }

      // Skip if last message was from the lead — WE need to reply, not follow up
      if (msgs.length) {
        const lastMsg = msgs[msgs.length - 1];
        if (lastMsg.role === "user") {
          logger.info("Skip follow-up — last message was from lead (we owe a reply)", {
            clientId: convo.client_id,
            subscriberId: convo.subscriber_id,
          });
          continue;
        }
      }

      const existingCount = await getFollowUpCount(convo.id);

      // All 3 follow-ups sent with no reply — mark as ghosted
      if (existingCount >= 3) {
        await markOutcome(convo.client_id, convo.subscriber_id, "ghosted");
        logger.info("Conversation marked ghosted after 3 follow-ups", {
          clientId: convo.client_id,
          subscriberId: convo.subscriber_id,
        });
        continue;
      }

      // Already has a pending follow-up — skip
      const { data: pending } = await supabase
        .from("follow_ups")
        .select("id")
        .eq("conversation_id", convo.id)
        .eq("status", "pending");

      if (pending?.length) continue;

      // Schedule next follow-up
      const nextNumber = existingCount + 1;
      const client = loadClient(convo.client_id);
      if (!client) continue;

      const message = await generateFollowUpMessage(
        client.name,
        client.personality,
        nextNumber
      );

      // Schedule: FU1 = now (already 24hrs), FU2 = +24hrs, FU3 = +48hrs
      const delayHours = nextNumber === 1 ? 0 : (nextNumber - 1) * 24;
      const scheduledAt = new Date(Date.now() + delayHours * 60 * 60 * 1000);

      await scheduleFollowUp(convo.id, convo.client_id, convo.subscriber_id, nextNumber, scheduledAt, message);

      logger.info("Follow-up scheduled", {
        clientId: convo.client_id,
        subscriberId: convo.subscriber_id,
        followUpNumber: nextNumber,
        scheduledAt: scheduledAt.toISOString(),
      });
    }
  } catch (err: any) {
    logger.error("Follow-up detection failed", { error: err.message });
  }
}

// ── Process due follow-ups — send them via Instagram ──

export async function processDueFollowUps(): Promise<void> {
  if (!supabase) return;

  try {
    const due = await getDueFollowUps();
    if (!due.length) return;

    logger.info("Processing due follow-ups", { count: due.length });

    for (const fu of due) {
      // Observe mode blocks every automated send, even ones queued earlier
      if (isObserveMode(fu.client_id)) continue;

      // Re-check conversation outcome (might have replied since scheduling)
      const { data: convo } = await supabase
        .from("conversations")
        .select("outcome")
        .eq("id", fu.conversation_id)
        .single();

      if (!convo || convo.outcome !== "active") {
        // They replied or were marked — cancel this follow-up
        await supabase.from("follow_ups").update({ status: "cancelled" }).eq("id", fu.id);
        logger.info("Follow-up cancelled — conversation no longer active", { followUpId: fu.id });
        continue;
      }

      // Check rate limit
      const rateStatus = rateLimiter.getStatus(fu.client_id);
      if (rateStatus.level === "critical") {
        logger.warn("Skipping follow-up — rate limit critical", { clientId: fu.client_id });
        continue;
      }

      // Load client for IG credentials
      const client = loadClient(fu.client_id);
      if (!client?.instagram?.accessToken) {
        logger.warn("Follow-up skipped — no IG credentials", { clientId: fu.client_id });
        continue;
      }

      const ig = client.instagram;

      // Send with natural delay
      try {
        await sendTypingOn(ig.accountId, ig.accessToken, fu.subscriber_id);
        await sleep(3000 + Math.random() * 4000);
        await sendInstagramText(ig.accountId, ig.accessToken, fu.subscriber_id, fu.message);
        rateLimiter.recordSent(fu.client_id);

        await markFollowUpSent(fu.id);
        await logEvent(fu.conversation_id, "follow_up_sent", undefined, fu.follow_up_number, {
          message: fu.message,
        });

        logger.info("Follow-up sent", {
          clientId: fu.client_id,
          subscriberId: fu.subscriber_id,
          followUpNumber: fu.follow_up_number,
        });
      } catch (err: any) {
        logger.error("Follow-up send failed", { followUpId: fu.id, error: err.message });
      }
    }
  } catch (err: any) {
    logger.error("Follow-up processing failed", { error: err.message });
  }
}
