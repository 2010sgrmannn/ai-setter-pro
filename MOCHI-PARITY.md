# Mochi Feature Parity

AI Setter Pro now covers every core capability Mochi (themochi.app) advertises — **including the dashboard**.

## Dashboard

Live at `{BASE_URL}/dashboard` (served by the backend itself, no separate deploy). Pages:

- **Overview** — lead stats, booking rate, 7-stage funnel, AI-vs-human comparison, latest activity, away banner
- **Inbox** — live conversation list (filters: needs human / hot / nurture / time_waster / booked), full thread view, one-click **Takeover** / **Handover to AI**, escalation panel with suggested replies, tag editor
- **Escalations** — the "AI confidence low" queue with copy/regenerate/resolve actions
- **A/B testing** — create experiments, per-variant booking rates, stop
- **Controls** — distribution slider (X% of new leads to AI), tag routing rules, away mode with return debrief
- **Playbook** — the AI's DNA: voice profile, hard rules, qualification, objections, offers, links
- **Research** — autoresearcher report + run trigger

Optional auth: set `DASHBOARD_KEY` env var on Railway — the admin API then requires the `x-dashboard-key` header and the dashboard prompts for the key once (stored in localStorage). Without the env var everything stays open (as before). This doc maps each Mochi feature to how it works here and which endpoints drive it. Everything works without Supabase (file-backed under `data/`); when Supabase is configured, state is mirrored there so the dashboard can read it.

---

## Feature map

| Mochi feature | Ours | Where |
|---|---|---|
| 7-stage conversation flow | Funnel stages: `opener → nurture → cta → objection_handling → follow_up → booked`, tracked per conversation, never regresses | `src/stage.ts` |
| Creator DNA training | Client config: personality, audience, offers, objections, social proof, qualification | `clients/*.json` |
| Smart escalation (AI confidence) | AI holds its reply, flags the convo `needs_human`, stores the draft as a suggested reply, pauses itself | `src/escalation.ts` |
| Booking automation | Booking link sent when qualified + confirmed (existed already) | `src/conversation.ts` |
| Percentage-based distribution | Route X% of new leads to AI, sticky assignment, AI-vs-human booking stats | `src/distribution.ts` |
| Setter playbook config + hard rules | `hardRules` array injected as non-negotiables in every prompt | `src/prompt.ts` |
| A/B testing | Experiments with variants on openers/objections/CTAs, deterministic split, per-variant booking rates | `src/experiments.ts` |
| Objection handling | Objections map in client config + objection stage detection (existed, now stage-aware) | `src/stage.ts` |
| Away mode | AI covers ALL conversations while you're out (bypasses trigger keywords) | `src/away.ts` |
| Return summary / debrief | Ending away mode returns stats + per-lead funnel position + AI-written summary | `src/away.ts` |
| Per-conversation takeover | Pause / resume / deploy-AI endpoints (existed already) | `src/server.ts` |
| Tag-triggered AI | Auto tags `hot` / `nurture` / `time_waster` + manual tags; rules decide which tags AI handles vs humans | `src/tags.ts` |
| Voice cloning | ElevenLabs voice notes (existed already) | `src/elevenlabs.ts` |

---

## New client config fields (all optional)

```json
{
  "hardRules": [
    "Minimum budget is $2k — politely disqualify below that",
    "No cursing",
    "Never offer a discount"
  ],
  "escalation": {
    "enabled": true,
    "keywords": ["cancel my subscription"],
    "priceObjectionLimit": 3
  },
  "aiDistribution": { "percentage": 100 },
  "tagRules": {
    "aiHandles": ["nurture", "time_waster"],
    "humanHandles": ["hot"]
  }
}
```

- **hardRules** — injected into every prompt as non-negotiable constraints.
- **escalation** — on by default. Hard signals (refund, legal, scam accusations, crisis language, "talk to a human", anger) always escalate; repeated price pushback escalates after `priceObjectionLimit` hits; ambiguous pushback in long conversations gets a cheap Haiku confidence check.
- **aiDistribution.percentage** — slice of NEW leads the AI handles (default 100). Existing conversations keep their assignment when you change it.
- **tagRules** — if `aiHandles` is set the AI only touches conversations carrying one of those tags; anything tagged with a `humanHandles` tag is always left alone. Away mode overrides both (AI covers everything).

---

## Endpoints

### Conversations (dashboard inbox)
- `GET /conversations/:clientId` — list (Supabase if configured, else file store). `?tag=hot` filters.
- `GET /conversations/:clientId/:subscriberId` — full history + metadata (stage, tags, escalation state).

### Smart escalation
- `GET /escalations/:clientId` — conversations flagged "human required" with reason + suggested reply.
- `POST /escalations/:clientId/:subscriberId/resolve` — clear the flag. Body `{"resumeAI": true}` hands the convo back to the AI.
- `POST /suggest/:clientId/:subscriberId` — draft a fresh suggested reply for the human setter.

### Away mode
- `POST /away/:clientId/start` — AI covers everything.
- `POST /away/:clientId/end` — returns the debrief: DMs handled, leads touched, qualified, booked, escalated, per-lead stage + next action, AI-written summary.
- `GET /away/:clientId` — current status.

### A/B testing
- `POST /experiments/:clientId` — body `{"name": "Opener test", "target": "opener", "variants": [{"name": "Direct", "instruction": "Open by asking about their business immediately"}, {"name": "Casual", "instruction": "Open with a casual compliment before any question"}]}`
- `GET /experiments/:clientId` — experiments + per-variant leads/booked/booking-rate.
- `POST /experiments/:clientId/:experimentId/stop`

### Distribution
- `GET /distribution/:clientId` — current percentage + AI vs human booking rates.
- `POST /distribution/:clientId` — body `{"percentage": 5}`.

### Tags
- `GET /tags/:clientId?tag=hot` — conversations by tag.
- `POST /tags/:clientId/:subscriberId` — body `{"add": ["vip"], "remove": ["time_waster"]}`.
- `GET /tag-rules/:clientId` / `POST /tag-rules/:clientId` — body `{"aiHandles": [...], "humanHandles": [...]}`.

### Takeover (existed already)
- `POST /pause/:clientId/:subscriberId` — human takes over.
- `POST /resume/:clientId/:subscriberId` — hand back to AI.
- `POST /deploy-ai/:clientId/:subscriberId` — activate AI + answer any unreplied message immediately.

---

## Webhook processing order (per incoming DM)

1. Log message (always, even if AI never replies)
2. Escalated conversation? → wait for human, stop
3. Away mode on? → AI handles everything (skip gates 4-5, auto-resume)
4. Distribution: lead assigned to human? → stop
5. Tag rules: lead type routed to human? → stop
6. Trigger keyword / pause gating (as before)
7. Junk filter → Haiku classify (auto-tags the lead) → routing
8. Generate reply → **escalation check** → send or hold + flag

## Supabase

Run `supabase-mochi-migration.sql` in the SQL editor to add: `tags`, `stage`, `needs_human`, `escalation_reason`, `suggested_reply`, `ai_assignment` columns on `conversations`, plus the `away_sessions` table.
