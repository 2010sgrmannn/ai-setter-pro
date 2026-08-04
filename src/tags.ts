import { ClientConfig } from "./types";
import { readJson, writeJson } from "./store";
import { getConvoMeta, updateConvoMeta, listConvoMeta, normalizeTag, ConvoMeta } from "./convo-meta";
import { logger } from "./logger";

// ── Lead tags + tag-triggered AI ──
// Leads get auto-tagged from their score (hot / nurture / time_waster) and can
// be tagged manually from the dashboard. Tag rules decide which lead types the
// AI handles vs which stay with human setters.

export const AUTO_TAGS = ["hot", "nurture", "time_waster"] as const;
const AUTO_TAG_RANK: Record<string, number> = { time_waster: 0, nurture: 1, hot: 2 };

export function autoTagFromScore(score: number): string {
  if (score >= 7) return "hot";
  if (score >= 4) return "nurture";
  return "time_waster";
}

// Apply the auto tag, replacing any previous auto tag (a lead can warm up from
// time_waster → nurture → hot). Manual tags are untouched. With onlyUpgrade,
// a default/unclassified score never downgrades a lead that already earned
// a hotter tag.
export function applyAutoTag(
  clientId: string,
  subscriberId: string,
  score: number,
  opts: { onlyUpgrade?: boolean } = {}
): ConvoMeta {
  const meta = getConvoMeta(clientId, subscriberId);
  const autoTag = autoTagFromScore(score);
  const currentAuto = meta.tags.find((t) => AUTO_TAGS.includes(t as any));

  if (opts.onlyUpgrade && currentAuto && AUTO_TAG_RANK[autoTag] <= AUTO_TAG_RANK[currentAuto]) {
    return meta;
  }

  const withoutAuto = meta.tags.filter((t) => !AUTO_TAGS.includes(t as any));
  return updateConvoMeta(clientId, subscriberId, { tags: [...withoutAuto, autoTag] });
}

// ── Tag rules (config default + runtime override) ──

export interface TagRules {
  aiHandles: string[];    // if non-empty, AI ONLY handles convos with one of these tags
  humanHandles: string[]; // convos with any of these tags are always left to humans
}

export function getTagRules(client: ClientConfig): TagRules {
  const override = readJson<Partial<TagRules> | null>(["settings", client.id, "tag-rules"], null);
  const source = override || client.tagRules || {};
  return {
    aiHandles: (source.aiHandles || []).map(normalizeTag),
    humanHandles: (source.humanHandles || []).map(normalizeTag),
  };
}

export function setTagRules(clientId: string, rules: Partial<TagRules>): TagRules {
  const next = {
    aiHandles: (rules.aiHandles || []).map(normalizeTag),
    humanHandles: (rules.humanHandles || []).map(normalizeTag),
  };
  writeJson(["settings", clientId, "tag-rules"], next);
  logger.info("Tag rules updated", { clientId, ...next });
  return next;
}

// Should the AI handle this conversation given its tags?
// Returns a reason string when the AI should stand down, null when it's clear to go.
export function tagBlocksAI(client: ClientConfig, subscriberId: string): string | null {
  const rules = getTagRules(client);
  if (!rules.aiHandles.length && !rules.humanHandles.length) return null;

  const meta = getConvoMeta(client.id, subscriberId);
  const tags = meta.tags;

  const humanTag = tags.find((t) => rules.humanHandles.includes(t));
  if (humanTag) return `tag "${humanTag}" is human-handled`;

  if (rules.aiHandles.length) {
    const hasAiTag = tags.some((t) => rules.aiHandles.includes(t));
    // Untagged leads haven't been classified yet — let the AI open, the auto
    // tag lands after the first scored message and the rule applies from then on.
    if (tags.length && !hasAiTag) return `no AI-handled tag (has: ${tags.join(", ") || "none"})`;
  }

  return null;
}

// List conversations carrying a tag (for the dashboard)
export function listByTag(clientId: string, tag?: string): ConvoMeta[] {
  const all = listConvoMeta(clientId);
  if (!tag) return all;
  const t = normalizeTag(tag);
  return all.filter((m) => m.tags.includes(t));
}
