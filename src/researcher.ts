import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { config } from "./config";
import { logger } from "./logger";
import { supabase } from "./supabase";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

const RESEARCH_DIR = path.resolve(__dirname, "..", "research");
const LEARNINGS_PATH = path.join(RESEARCH_DIR, "learnings.json");

// ── Types ──

interface ConversationSummary {
  id: string;
  clientId: string;
  outcome: string;
  messageCount: number;
  leadScore: number;
  phase: string;
  playbook: string;
  messages: Array<{ role: string; content: string }>;
}

interface Insights {
  bestOpeners: string[];
  worstOpeners: string[];
  optimalPitchMessage: number;
  optimalQuestionCount: number;
  effectiveObjectionResponses: Record<string, string>;
  ineffectivePatterns: string[];
  recommendations: string[];
}

interface Learnings {
  lastAnalyzedAt: string;
  totalConversations: number;
  bookedCount: number;
  ghostedCount: number;
  winRate: number;
  avgMessagesToBook: number;
  insights: Insights;
}

// ── Load completed conversations from Supabase ──

async function loadCompletedConversations(clientId?: string): Promise<ConversationSummary[]> {
  if (!supabase) return [];

  try {
    let query = supabase
      .from("conversations")
      .select("id, client_id, outcome, message_count, lead_score, phase, playbook, messages")
      .in("outcome", ["booked", "ghosted", "not_interested"])
      .gte("message_count", 3);

    if (clientId) query = query.eq("client_id", clientId);

    const { data } = await query.order("created_at", { ascending: false }).limit(200);

    return (data || []).map((c: any) => ({
      id: c.id,
      clientId: c.client_id,
      outcome: c.outcome,
      messageCount: c.message_count,
      leadScore: c.lead_score,
      phase: c.phase,
      playbook: c.playbook || "default",
      messages: c.messages || [],
    }));
  } catch (err: any) {
    logger.error("Failed to load conversations for research", { error: err.message });
    return [];
  }
}

// ── Summarize a conversation for analysis (don't send full text) ──

function summarizeConversation(convo: ConversationSummary): string {
  const msgs = convo.messages.slice(0, 20);
  const lines = msgs.map((m, i) => `[${m.role === "user" ? "LEAD" : "SETTER"}] (msg ${i + 1}): ${m.content.slice(0, 150)}`);

  return `OUTCOME: ${convo.outcome} | MESSAGES: ${convo.messageCount} | SCORE: ${convo.leadScore}
${lines.join("\n")}`;
}

// ── Use Claude to analyze a batch of conversations ──

async function generateInsights(
  winners: ConversationSummary[],
  losers: ConversationSummary[]
): Promise<Insights> {
  const winnerSummaries = winners.slice(0, 10).map(summarizeConversation).join("\n\n---\n\n");
  const loserSummaries = losers.slice(0, 10).map(summarizeConversation).join("\n\n---\n\n");

  try {
    const response = await anthropic.messages.create({
      model: config.anthropic.model,
      max_tokens: 1500,
      // JSON-only output expected at content[0] — a thinking block would break parsing
      thinking: { type: "disabled" },
      system: `You are a sales conversation analyst. Analyze these setter conversations to find patterns that lead to bookings vs ghosting. Be specific and actionable.

Return ONLY valid JSON with this structure:
{
  "bestOpeners": ["opener patterns that led to bookings"],
  "worstOpeners": ["opener patterns that led to ghosting"],
  "optimalPitchMessage": <number - best message number to pitch>,
  "optimalQuestionCount": <number - how many questions before pitching works best>,
  "effectiveObjectionResponses": {"objection": "what worked"},
  "ineffectivePatterns": ["things the setter did that caused ghosting"],
  "recommendations": ["specific actionable improvements"]
}`,
      messages: [{
        role: "user",
        content: `WINNING CONVERSATIONS (led to booking):\n\n${winnerSummaries || "No winning conversations yet."}\n\n---\n\nLOSING CONVERSATIONS (ghosted or rejected):\n\n${loserSummaries || "No losing conversations yet."}\n\nAnalyze the patterns. What did winners do differently from losers?`,
      }],
    });

    const raw = response.content[0].type === "text" ? response.content[0].text : "{}";
    // Extract JSON from response (might have markdown wrapping)
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
    throw new Error("No JSON found in response");
  } catch (err: any) {
    logger.error("Insight generation failed", { error: err.message });
    return {
      bestOpeners: [],
      worstOpeners: [],
      optimalPitchMessage: 7,
      optimalQuestionCount: 3,
      effectiveObjectionResponses: {},
      ineffectivePatterns: [],
      recommendations: ["Not enough data to generate insights yet"],
    };
  }
}

// ── Main analysis function ──

export async function analyzeConversations(clientId?: string): Promise<Learnings> {
  logger.info("Starting conversation analysis", { clientId: clientId || "all" });

  const conversations = await loadCompletedConversations(clientId);

  if (conversations.length < 3) {
    logger.info("Not enough conversations to analyze", { count: conversations.length });
    const empty: Learnings = {
      lastAnalyzedAt: new Date().toISOString(),
      totalConversations: conversations.length,
      bookedCount: 0,
      ghostedCount: 0,
      winRate: 0,
      avgMessagesToBook: 0,
      insights: {
        bestOpeners: [],
        worstOpeners: [],
        optimalPitchMessage: 7,
        optimalQuestionCount: 3,
        effectiveObjectionResponses: {},
        ineffectivePatterns: [],
        recommendations: ["Need at least 3 completed conversations to generate insights"],
      },
    };
    saveLearnings(empty);
    return empty;
  }

  const winners = conversations.filter((c) => c.outcome === "booked");
  const losers = conversations.filter((c) => c.outcome !== "booked");

  const avgMessagesToBook = winners.length
    ? Math.round((winners.reduce((sum, c) => sum + c.messageCount, 0) / winners.length) * 10) / 10
    : 0;

  const insights = await generateInsights(winners, losers);

  const learnings: Learnings = {
    lastAnalyzedAt: new Date().toISOString(),
    totalConversations: conversations.length,
    bookedCount: winners.length,
    ghostedCount: losers.filter((c) => c.outcome === "ghosted").length,
    winRate: Math.round((winners.length / conversations.length) * 1000) / 10,
    avgMessagesToBook,
    insights,
  };

  saveLearnings(learnings);

  logger.info("Analysis complete", {
    total: learnings.totalConversations,
    winRate: learnings.winRate + "%",
    avgMessages: learnings.avgMessagesToBook,
    recommendations: insights.recommendations.length,
  });

  return learnings;
}

// ── Save learnings to disk ──

function saveLearnings(learnings: Learnings): void {
  if (!fs.existsSync(RESEARCH_DIR)) fs.mkdirSync(RESEARCH_DIR, { recursive: true });
  fs.writeFileSync(LEARNINGS_PATH, JSON.stringify(learnings, null, 2));
  logger.info("Learnings saved", { path: LEARNINGS_PATH });
}

// ── Load learnings from disk ──

export function loadLearnings(): Learnings | null {
  if (!fs.existsSync(LEARNINGS_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(LEARNINGS_PATH, "utf-8"));
  } catch {
    return null;
  }
}

// ── Human-readable report ──

export function getResearchReport(clientId?: string): string {
  const learnings = loadLearnings();
  if (!learnings) return "No research data yet. Run POST /research/run to analyze conversations.";

  const i = learnings.insights;
  const lines = [
    `=== AI SETTER RESEARCH REPORT ===`,
    `Last analyzed: ${learnings.lastAnalyzedAt}`,
    `Total conversations: ${learnings.totalConversations}`,
    `Booked: ${learnings.bookedCount} | Ghosted: ${learnings.ghostedCount}`,
    `Win rate: ${learnings.winRate}%`,
    `Avg messages to book: ${learnings.avgMessagesToBook}`,
    ``,
    `--- WHAT WORKS ---`,
    `Best openers: ${i.bestOpeners.join(" | ") || "N/A"}`,
    `Optimal pitch at message: ${i.optimalPitchMessage}`,
    `Optimal questions before pitch: ${i.optimalQuestionCount}`,
    ``,
    `--- WHAT DOESN'T WORK ---`,
    `Worst openers: ${i.worstOpeners.join(" | ") || "N/A"}`,
    `Ineffective patterns: ${i.ineffectivePatterns.join(" | ") || "N/A"}`,
    ``,
    `--- RECOMMENDATIONS ---`,
    ...i.recommendations.map((r, idx) => `${idx + 1}. ${r}`),
  ];

  return lines.join("\n");
}
