import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { config } from "./config";
import { logger } from "./logger";

// ── Supabase client (optional — works without it) ──

let supabase: SupabaseClient | null = null;

const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || "";

if (SUPABASE_URL && SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  logger.info("Supabase connected", { url: SUPABASE_URL });
} else {
  logger.info("Supabase not configured — running without analytics");
}

// ── Conversation tracking ──

export async function upsertConversation(data: {
  clientId: string;
  subscriberId: string;
  igUsername?: string;
  igName?: string;
  country?: string;
  niche?: string;
  playbook?: string;
  vehicle?: string;
  messages: any[];
  messageCount: number;
  outcome?: string;
  phase?: string;
  leadScore?: number;
}): Promise<string | null> {
  if (!supabase) return null;

  try {
    // Check if conversation exists — use limit(1) to handle duplicates
    const { data: rows } = await supabase
      .from("conversations")
      .select("id")
      .eq("client_id", data.clientId)
      .eq("subscriber_id", data.subscriberId)
      .order("message_count", { ascending: false })
      .limit(1);

    const existing = rows?.[0];

    if (existing) {
      // Merge messages: fetch existing, append only new ones
      const { data: currentRows } = await supabase
        .from("conversations")
        .select("messages")
        .eq("id", existing.id)
        .limit(1);
      const current = currentRows?.[0];
      const existingMsgs: any[] = current?.messages || [];
      const existingContents = new Set(existingMsgs.map((m: any) => `${m.role}:${m.content}`));
      const newMsgs = data.messages.filter((m: any) => !existingContents.has(`${m.role}:${m.content}`));
      const mergedMessages = [...existingMsgs, ...newMsgs];

      await supabase
        .from("conversations")
        .update({
          messages: mergedMessages,
          message_count: mergedMessages.length,
          outcome: data.outcome || "active",
          phase: data.phase || "opening",
          lead_score: data.leadScore || 0,
          last_message_at: new Date().toISOString(),
          ...(data.igUsername && { ig_username: data.igUsername }),
          ...(data.igName && { ig_name: data.igName }),
          ...(data.country && { country: data.country }),
        })
        .eq("id", existing.id);

      return existing.id;
    } else {
      // Create new
      const { data: inserted } = await supabase
        .from("conversations")
        .insert({
          client_id: data.clientId,
          subscriber_id: data.subscriberId,
          ig_username: data.igUsername,
          ig_name: data.igName,
          country: data.country,
          niche: data.niche,
          playbook: data.playbook || "default",
          vehicle: data.vehicle,
          messages: data.messages,
          message_count: data.messageCount,
          outcome: data.outcome || "active",
          phase: data.phase || "opening",
          lead_score: data.leadScore || 0,
        })
        .select("id")
        .single();

      return inserted?.id || null;
    }
  } catch (err: any) {
    logger.error("Supabase upsert failed", { error: err.message });
    return null;
  }
}

// ── Mark conversation outcome ──

export async function markOutcome(
  clientId: string,
  subscriberId: string,
  outcome: "booked" | "ghosted" | "not_interested" | "unqualified"
): Promise<void> {
  if (!supabase) return;

  try {
    const update: any = { outcome };
    if (outcome === "booked") {
      update.booked_at = new Date().toISOString();
    }

    await supabase
      .from("conversations")
      .update(update)
      .eq("client_id", clientId)
      .eq("subscriber_id", subscriberId);
  } catch (err: any) {
    logger.error("Supabase mark outcome failed", { error: err.message });
  }
}

// ── Log a conversation event ──

export async function logEvent(
  conversationId: string,
  eventType: string,
  phase?: string,
  messageNumber?: number,
  data?: any
): Promise<void> {
  if (!supabase) return;

  try {
    await supabase.from("conversation_events").insert({
      conversation_id: conversationId,
      event_type: eventType,
      phase,
      message_number: messageNumber,
      data: data || {},
    });
  } catch (err: any) {
    logger.error("Supabase log event failed", { error: err.message });
  }
}

// ── Schedule a follow-up ──

export async function scheduleFollowUp(
  conversationId: string,
  clientId: string,
  subscriberId: string,
  followUpNumber: number,
  scheduledAt: Date,
  message: string
): Promise<void> {
  if (!supabase) return;

  try {
    await supabase.from("follow_ups").insert({
      conversation_id: conversationId,
      client_id: clientId,
      subscriber_id: subscriberId,
      follow_up_number: followUpNumber,
      scheduled_at: scheduledAt.toISOString(),
      message,
    });
  } catch (err: any) {
    logger.error("Supabase schedule follow-up failed", { error: err.message });
  }
}

// ── Get pending follow-ups that are due ──

export async function getDueFollowUps(): Promise<any[]> {
  if (!supabase) return [];

  try {
    const { data } = await supabase
      .from("follow_ups")
      .select("*")
      .eq("status", "pending")
      .lte("scheduled_at", new Date().toISOString())
      .order("scheduled_at", { ascending: true });

    return data || [];
  } catch (err: any) {
    logger.error("Supabase get follow-ups failed", { error: err.message });
    return [];
  }
}

// ── Mark follow-up as sent ──

export async function markFollowUpSent(followUpId: string): Promise<void> {
  if (!supabase) return;

  try {
    await supabase
      .from("follow_ups")
      .update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("id", followUpId);
  } catch (err: any) {
    logger.error("Supabase mark follow-up sent failed", { error: err.message });
  }
}

// ── Get playbook stats ──

export async function getPlaybookStats(niche?: string): Promise<any[]> {
  if (!supabase) return [];

  try {
    let query = supabase
      .from("playbooks")
      .select("*")
      .eq("active", true);

    if (niche) query = query.eq("niche", niche);

    const { data } = await query.order("conversion_rate", { ascending: false });
    return data || [];
  } catch (err: any) {
    logger.error("Supabase get playbook stats failed", { error: err.message });
    return [];
  }
}

// ── Update playbook stats after a conversation ──

export async function updatePlaybookStats(
  playbookName: string,
  booked: boolean
): Promise<void> {
  if (!supabase) return;

  try {
    const { data: playbook } = await supabase
      .from("playbooks")
      .select("total_uses, total_bookings")
      .eq("name", playbookName)
      .single();

    if (playbook) {
      const newUses = playbook.total_uses + 1;
      const newBookings = playbook.total_bookings + (booked ? 1 : 0);

      await supabase
        .from("playbooks")
        .update({
          total_uses: newUses,
          total_bookings: newBookings,
          conversion_rate: newBookings / newUses,
          updated_at: new Date().toISOString(),
        })
        .eq("name", playbookName);
    }
  } catch (err: any) {
    logger.error("Supabase update playbook stats failed", { error: err.message });
  }
}

// ── Get conversations that went silent (for ghost detection) ──

export async function getGhostedConversations(
  hoursInactive: number = 24
): Promise<any[]> {
  if (!supabase) return [];

  try {
    const cutoff = new Date(Date.now() - hoursInactive * 60 * 60 * 1000).toISOString();

    const { data } = await supabase
      .from("conversations")
      .select("*")
      .eq("outcome", "active")
      .eq("ai_paused", false)
      .lt("last_message_at", cutoff)
      .gte("message_count", 3);

    return data || [];
  } catch (err: any) {
    logger.error("Supabase get ghosted failed", { error: err.message });
    return [];
  }
}

// ── Analytics: conversion rate by client ──

export async function getClientStats(clientId: string): Promise<{
  total: number;
  booked: number;
  ghosted: number;
  conversionRate: number;
  avgMessages: number;
} | null> {
  if (!supabase) return null;

  try {
    const { data } = await supabase
      .from("conversations")
      .select("outcome, message_count")
      .eq("client_id", clientId);

    if (!data || data.length === 0) return null;

    const total = data.length;
    const booked = data.filter((c) => c.outcome === "booked").length;
    const ghosted = data.filter((c) => c.outcome === "ghosted").length;
    const avgMessages = data.reduce((sum, c) => sum + c.message_count, 0) / total;

    return {
      total,
      booked,
      ghosted,
      conversionRate: total > 0 ? booked / total : 0,
      avgMessages: Math.round(avgMessages * 10) / 10,
    };
  } catch (err: any) {
    logger.error("Supabase client stats failed", { error: err.message });
    return null;
  }
}

// ── Log a single message to Supabase (always, regardless of AI state) ──

// Returns the message count after logging (0 when Supabase is unavailable) —
// passive stage tracking uses it to know how deep the conversation is.
export async function logMessageToSupabase(
  clientId: string,
  subscriberId: string,
  content: string,
  role: "user" | "assistant" | "assistant_manual",
  igUsername?: string,
  igName?: string,
): Promise<number> {
  if (!supabase) return 0;

  const message = {
    role: role === "assistant_manual" ? "assistant" : role,
    content,
    timestamp: new Date().toISOString(),
    ...(role === "assistant_manual" ? { manual: true } : {}),
  };

  try {
    // Check if conversation exists — use limit 1 to handle duplicates
    const { data: rows } = await supabase
      .from("conversations")
      .select("id, messages, message_count")
      .eq("client_id", clientId)
      .eq("subscriber_id", subscriberId)
      .order("message_count", { ascending: false })
      .limit(1);

    const existing = rows?.[0];

    if (existing) {
      // Update existing conversation
      const messages = [...(existing.messages || []), message];
      await supabase
        .from("conversations")
        .update({
          messages,
          message_count: messages.length,
          last_message_at: new Date().toISOString(),
          ...(igUsername ? { ig_username: igUsername } : {}),
          ...(igName ? { ig_name: igName } : {}),
        })
        .eq("id", existing.id);
      return messages.length;
    } else {
      // Create new conversation — AI paused by default (manual mode)
      await supabase
        .from("conversations")
        .insert({
          client_id: clientId,
          subscriber_id: subscriberId,
          messages: [message],
          message_count: 1,
          outcome: "active",
          phase: "opening",
          lead_score: 0,
          first_message_at: new Date().toISOString(),
          last_message_at: new Date().toISOString(),
          ai_paused: true,
          ...(igUsername ? { ig_username: igUsername } : {}),
          ...(igName ? { ig_name: igName } : {}),
        });
      return 1;
    }
  } catch (err: any) {
    logger.error("Supabase logMessageToSupabase failed", { error: err.message });
  }
  return 0;
}

export { supabase };
