import { readJson, writeJson, listJson } from "./store";
import { supabase } from "./supabase";
import { logger } from "./logger";
import { FunnelStage } from "./stage";

// ── Per-conversation metadata ──
// File-backed (works without Supabase) and mirrored to the Supabase
// conversations row when configured so the dashboard can read it.

export interface ConvoMeta {
  clientId: string;
  subscriberId: string;
  tags: string[];
  stage?: FunnelStage;
  // Smart escalation
  needsHuman: boolean;
  escalationReason?: string;
  suggestedReply?: string;
  escalatedAt?: string;
  // Percentage-based distribution: was this lead assigned to AI or human?
  assignment?: "ai" | "human";
  // A/B testing: experimentId → variantId
  experiments: Record<string, string>;
  bookedAt?: string;
  updatedAt?: string;
}

function emptyMeta(clientId: string, subscriberId: string): ConvoMeta {
  return { clientId, subscriberId, tags: [], needsHuman: false, experiments: {} };
}

export function getConvoMeta(clientId: string, subscriberId: string): ConvoMeta {
  return readJson(["meta", clientId, subscriberId], emptyMeta(clientId, subscriberId));
}

export function updateConvoMeta(
  clientId: string,
  subscriberId: string,
  patch: Partial<ConvoMeta>
): ConvoMeta {
  const current = getConvoMeta(clientId, subscriberId);
  const next: ConvoMeta = { ...current, ...patch, clientId, subscriberId, updatedAt: new Date().toISOString() };
  writeJson(["meta", clientId, subscriberId], next);
  mirrorToSupabase(next).catch(() => {});
  return next;
}

export function listConvoMeta(clientId: string): ConvoMeta[] {
  return listJson(["meta", clientId]).map((subscriberId) => getConvoMeta(clientId, subscriberId));
}

async function mirrorToSupabase(meta: ConvoMeta): Promise<void> {
  if (!supabase) return;
  try {
    await supabase
      .from("conversations")
      .update({
        tags: meta.tags,
        stage: meta.stage || null,
        needs_human: meta.needsHuman,
        escalation_reason: meta.escalationReason || null,
        suggested_reply: meta.suggestedReply || null,
        ai_assignment: meta.assignment || null,
      })
      .eq("client_id", meta.clientId)
      .eq("subscriber_id", meta.subscriberId);
  } catch (err: any) {
    logger.warn("Convo meta mirror failed", { error: err.message });
  }
}

// ── Tag helpers ──

export function addTags(clientId: string, subscriberId: string, tags: string[]): ConvoMeta {
  const meta = getConvoMeta(clientId, subscriberId);
  const merged = Array.from(new Set([...meta.tags, ...tags.map((t) => normalizeTag(t))]));
  return updateConvoMeta(clientId, subscriberId, { tags: merged });
}

export function removeTags(clientId: string, subscriberId: string, tags: string[]): ConvoMeta {
  const meta = getConvoMeta(clientId, subscriberId);
  const remove = new Set(tags.map((t) => normalizeTag(t)));
  return updateConvoMeta(clientId, subscriberId, { tags: meta.tags.filter((t) => !remove.has(t)) });
}

export function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, "_");
}
