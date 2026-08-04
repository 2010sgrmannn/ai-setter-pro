import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { logger } from "./logger";
import { readJson, writeJson } from "./store";
import { FunnelStage, stageNextAction } from "./stage";
import { supabase } from "./supabase";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── Away mode ──
// Traveling? Sick day? Weekend? Flip away mode on and the AI covers every
// conversation until you're back — then hands you a debrief of everything it
// did: who it talked to, where they are in the funnel, what to do next.

export interface AwayLeadActivity {
  subscriberId: string;
  name?: string;
  messagesHandled: number;
  stage?: FunnelStage;
  escalated?: boolean;
  booked?: boolean;
  lastMessageAt: string;
}

export interface AwaySession {
  clientId: string;
  active: boolean;
  startedAt: string;
  endedAt?: string;
  dmsHandled: number;
  leads: Record<string, AwayLeadActivity>;
  summary?: string;
}

function sessionKey(clientId: string): string[] {
  return ["away", clientId];
}

export function getAwaySession(clientId: string): AwaySession | null {
  return readJson<AwaySession | null>(sessionKey(clientId), null);
}

export function isAway(clientId: string): boolean {
  return getAwaySession(clientId)?.active === true;
}

export function startAway(clientId: string): AwaySession {
  const session: AwaySession = {
    clientId,
    active: true,
    startedAt: new Date().toISOString(),
    dmsHandled: 0,
    leads: {},
  };
  writeJson(sessionKey(clientId), session);
  logger.info("Away mode ON — AI covering all conversations", { clientId });
  return session;
}

// Record what the AI did while the coach was away
export function recordAwayActivity(
  clientId: string,
  subscriberId: string,
  update: { name?: string; stage?: FunnelStage; escalated?: boolean; booked?: boolean }
): void {
  const session = getAwaySession(clientId);
  if (!session?.active) return;

  const lead: AwayLeadActivity = session.leads[subscriberId] || {
    subscriberId,
    messagesHandled: 0,
    lastMessageAt: new Date().toISOString(),
  };

  lead.messagesHandled += 1;
  lead.lastMessageAt = new Date().toISOString();
  if (update.name) lead.name = update.name;
  if (update.stage) lead.stage = update.stage;
  if (update.escalated) lead.escalated = true;
  if (update.booked) lead.booked = true;

  session.leads[subscriberId] = lead;
  session.dmsHandled += 1;
  writeJson(sessionKey(clientId), session);
}

// ── Return summary — the post-mission debrief ──

export interface AwayDebrief {
  startedAt: string;
  endedAt: string;
  dmsHandled: number;
  leadsTouched: number;
  qualified: number;
  booked: number;
  escalated: number;
  leads: Array<AwayLeadActivity & { nextAction: string }>;
  summary: string;
}

export async function endAway(clientId: string): Promise<AwayDebrief | null> {
  const session = getAwaySession(clientId);
  if (!session?.active) return null;

  session.active = false;
  session.endedAt = new Date().toISOString();

  const leads = Object.values(session.leads);
  const qualified = leads.filter((l) => l.stage && ["cta", "objection_handling", "follow_up", "booked"].includes(l.stage)).length;
  const booked = leads.filter((l) => l.booked || l.stage === "booked").length;
  const escalated = leads.filter((l) => l.escalated).length;

  const summary = await writeSummary(session, { qualified, booked, escalated });
  session.summary = summary;
  writeJson(sessionKey(clientId), session);

  // Log the session to Supabase for the dashboard, best-effort
  if (supabase) {
    supabase
      .from("away_sessions")
      .insert({
        client_id: clientId,
        started_at: session.startedAt,
        ended_at: session.endedAt,
        dms_handled: session.dmsHandled,
        leads_touched: leads.length,
        qualified,
        booked,
        escalated,
        summary,
      })
      .then(({ error }) => {
        if (error) logger.warn("Away session log failed", { error: error.message });
      });
  }

  logger.info("Away mode OFF — debrief ready", { clientId, dmsHandled: session.dmsHandled, booked });

  return {
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    dmsHandled: session.dmsHandled,
    leadsTouched: leads.length,
    qualified,
    booked,
    escalated,
    leads: leads
      .sort((a, b) => b.messagesHandled - a.messagesHandled)
      .map((l) => ({ ...l, nextAction: l.stage ? stageNextAction(l.stage) : "Review conversation" })),
    summary,
  };
}

async function writeSummary(
  session: AwaySession,
  totals: { qualified: number; booked: number; escalated: number }
): Promise<string> {
  const leads = Object.values(session.leads);
  if (!leads.length) return "All quiet — no new conversations while you were away.";

  const leadLines = leads
    .map((l) => `- ${l.name || l.subscriberId}: ${l.messagesHandled} msgs, stage: ${l.stage || "unknown"}${l.booked ? ", BOOKED" : ""}${l.escalated ? ", needs you" : ""}`)
    .join("\n");

  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.classifierModel,
      max_tokens: 300,
      system: `You write a short "while you were away" debrief for a coach whose AI setter covered their Instagram DMs. Be concrete and actionable. 3-6 sentences max. Plain text, no markdown. Lead with the wins (bookings), then what needs their attention.`,
      messages: [
        {
          role: "user",
          content: `Away since ${session.startedAt}. DMs handled: ${session.dmsHandled}. Leads: ${leads.length}. Qualified: ${totals.qualified}. Booked: ${totals.booked}. Escalated to human: ${totals.escalated}.\n\nPer lead:\n${leadLines}`,
        },
      ],
    });
    return response.content[0].type === "text" ? response.content[0].text.trim() : fallbackSummary(session, totals);
  } catch {
    return fallbackSummary(session, totals);
  }
}

function fallbackSummary(session: AwaySession, totals: { qualified: number; booked: number; escalated: number }): string {
  const leads = Object.keys(session.leads).length;
  return `While you were away the AI handled ${session.dmsHandled} DMs across ${leads} leads. ${totals.qualified} qualified, ${totals.booked} booked, ${totals.escalated} waiting on you.`;
}
