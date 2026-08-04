# AI Setter Pro — Claude Code Guide

This file tells Claude Code everything it needs to know about this project so you can work with it conversationally. When you open Claude Code in this repo, Claude will already understand the architecture and can help you onboard clients, debug issues, and customize the bot without you having to read every file.

---

## WHAT THIS PROJECT IS

An autonomous AI setter that replies to Instagram DMs on behalf of coaches, creators, and business owners. It qualifies leads, handles objections, books calls, and follows up with ghosted leads — all while sounding like the client.

The bot uses a phase-based system prompt that adapts to where the conversation is at (opening → qualifying → pitching → closing). Each phase only loads relevant rules so token costs stay low.

---

## KEY FILES (in order of importance)

- **`src/prompt.ts`** — the brain. Builds the system prompt from client config + current phase. This is where the setter framework lives.
- **`src/phase.ts`** — detects what phase the conversation is in based on message count + intent signals
- **`src/conversation.ts`** — main conversation handler. Calls Claude, manages history, logs to Supabase
- **`src/server.ts`** — Express server with webhook, demo endpoint, research endpoints, follow-up intervals
- **`src/filter.ts`** — 3-tier lead filter (instant skip → Haiku classify → route)
- **`src/scoring.ts`** — lead routing logic (ignore cold / Haiku ack / Sonnet normal / Sonnet fast-track)
- **`src/rate-limiter.ts`** — sliding window rate limiter (Instagram 200 DM/hr protection)
- **`src/follow-up.ts`** — ghosted lead recovery (24/48/72hr auto-messages)
- **`src/researcher.ts`** — autoresearcher that analyzes winning conversations and extracts insights
- **`src/escalation.ts`** — smart escalation: AI flags low-confidence convos for humans + drafts suggested replies
- **`src/away.ts`** — away mode: AI covers all convos while coach is out, then generates a return debrief
- **`src/experiments.ts`** — A/B testing engine (opener/objection/CTA variants + per-variant booking stats)
- **`src/distribution.ts`** — percentage-based AI/human lead routing with performance comparison
- **`src/tags.ts`** — lead tags (hot/nurture/time_waster) + tag rules for which lead types AI handles
- **`src/stage.ts`** — 7-stage funnel tracking (opener → nurture → cta → objection_handling → follow_up → booked)
- **`src/convo-meta.ts`** — per-conversation metadata (tags, stage, escalation state), file-backed + Supabase mirror
- **`src/store.ts`** — JSON file store under `data/` (everything works without Supabase)
- **`src/supabase.ts`** — Supabase client for conversation logging + analytics
- **`src/instagram.ts`** — Instagram Graph API wrapper + profile lookup
- **`src/elevenlabs.ts`** — voice note generation
- **`clients/*.json`** — per-client config files (one file per client)
- **`research/learnings.json`** — autoresearcher output (insights from past conversations)

---

## CLIENT CONFIG STRUCTURE

Each client is a JSON file in `clients/`. The structure is:

```json
{
  "id": "clientname",
  "name": "First Name",
  "brand": "Brand Name",
  "personality": "How they talk. 2-3 sentences describing their vibe.",
  "audience": "Who they help. Their ideal customer.",
  "offers": [{
    "name": "Offer name",
    "price": "discussed on call",
    "description": "What's included",
    "spotsAvailable": "limited spots",
    "whenToOffer": "After qualifying",
    "sellingPoints": ["point 1", "point 2"]
  }],
  "qualification": ["Question 1", "Question 2"],
  "objections": {
    "how much is it": "their natural response",
    "I need to think about it": "their response"
  },
  "socialProof": ["Story 1", "Story 2"],
  "links": {
    "booking": {
      "url": "https://calendly.com/...",
      "description": "free strategy call"
    }
  },
  "voice": {
    "elevenLabsVoiceId": "voice_id_here",
    "stability": 0.5,
    "similarityBoost": 0.75,
    "style": 0.3
  },
  "instagram": {
    "accessToken": "IGQVJ...",
    "accountId": "17841..."
  },
  "triggerKeywords": ["ELITE"],
  "rules": {
    "maxSentencesPerMessage": 2,
    "lowercase": true,
    "useEmojis": false,
    "maxWordsPerPart": 12
  }
}
```

When a new client is added:
1. Create `clients/{clientname}.json` following the structure above
2. Push to GitHub (Railway auto-deploys) OR call `POST /reload/clientname` to reload without restarting
3. Test with your own Instagram first

---

## HOW THE SETTER WORKS (phases)

1. **Opening** (msg 1-4): Acknowledge + ask ONE question. No pitching. Prompt loads: identity + audience + opener rules
2. **Qualifying** (msg 5-10): Dig deeper. Get them talking. Prompt adds: qualification questions + dig deeper rules
3. **Pitching** (msg 11-16): Validate + seed offer. Prompt loads: offers + social proof + validate rules
4. **Closing** (msg 17+): Handle objections + send link. Prompt loads: objections + links + close rules

Phase can jump ahead based on intent signals:
- Buying signals ("send it", "I'm in") → closing
- Price question → pitching
- "What's included", "1:1 vs group" → pitching
- Offer question in msg 1-2 → qualifying

---

## RULES THE BOT FOLLOWS

- ONE question per reply across ALL ||| parts combined
- Zero commas (people don't text with commas)
- 5-10 words per message part max
- 1-3 messages per reply using ||| to separate
- Lowercase (unless `rules.lowercase = false`)
- No emojis (unless `rules.useEmojis = true`)
- No "as an AI" or breaking character
- Never paste links directly — say "I'll send it" and the system handles it
- Never say "no fluff", "no hype", "no BS" or marketing cliches
- Don't state the obvious (if they said "I'm a fitness coach" don't reply "so you're in fitness")

---

## WHEN USER WANTS TO ONBOARD A CLIENT

Walk them through it conversationally. Ask them for:

1. **Client name + brand**
2. **Instagram handle + who they sell to**
3. **What they sell** (offer details, price, what's included, booking link)
4. **Their personality** (casual? professional? funny? ask for 2-3 example DMs they've sent)
5. **Qualification questions** (what do they need to know before pitching?)
6. **3-5 common objections + how they handle them**
7. **2-3 success stories / social proof**
8. **Voice recording** (optional — 2-3 min of them talking)
9. **Selling vehicle preference** (calendar link / direct checkout / anti-VSL / pilot program)

Once you have the info, create `clients/{clientname}.json` for them and walk them through the Meta Developer setup (see `ONBOARDING.md` Phase 3). Then push to GitHub.

---

## WHEN USER WANTS TO FIX THE BOT'S BEHAVIOR

If the bot is:
- Asking wrong questions → edit `qualification` array in their client config
- Handling an objection badly → add/update the `objections` map
- Using the wrong personality → update `personality` field
- Pitching too early → check `optimalPitchMessage` in `research/learnings.json` and adjust
- Sending too many messages → remind user the rules are in `src/prompt.ts` MESSAGE FORMAT RULES section
- Not matching their vibe → update `personality` with more specific examples

Always run `POST /reload/{clientname}` after editing a config so they don't have to restart the server.

---

## WHEN USER WANTS TO TEST THE BOT

Point them to the demo endpoint:
```
POST /demo/{clientId}
Body: { session_id, message, niche?, vehicle? }
```

Or the AI-SETTER-DEMO repo (separate) which has a React frontend.

For Instagram testing:
1. DM the client's Instagram from their own personal account
2. If `triggerKeywords` is set, send that keyword first
3. Check Supabase conversations table to see what's logged
4. Check Railway logs for errors

---

## ENVIRONMENT VARIABLES

Required:
- `ANTHROPIC_API_KEY` — Claude Sonnet + Haiku
- `BASE_URL` — Railway app URL (for audio file hosting)
- `WEBHOOK_VERIFY_TOKEN` — any string, must match Meta app webhook config

Optional:
- `ELEVENLABS_API_KEY` — for voice notes
- `SUPABASE_URL` — for analytics (without it, still works but no logging)
- `SUPABASE_SERVICE_KEY` — for analytics

---

## USEFUL ENDPOINTS

- `GET /health` — check server status and loaded clients
- `POST /reload/{clientId}` — reload a client config without restarting
- `POST /reset/{clientId}/{subscriberId}` — clear a conversation history
- `POST /demo/{clientId}` — test the bot without Instagram
- `POST /research/run` — trigger the autoresearcher manually
- `GET /research/report` — human-readable research report
- `GET /research/learnings` — raw learnings JSON
- `GET /conversations/{clientId}` — dashboard inbox (add `?tag=hot` to filter)
- `GET /escalations/{clientId}` — convos flagged "human required" + suggested replies
- `POST /away/{clientId}/start` / `POST /away/{clientId}/end` — away mode + return debrief
- `POST /experiments/{clientId}` / `GET /experiments/{clientId}` — A/B tests + stats
- `GET|POST /distribution/{clientId}` — % of new leads AI handles + AI-vs-human stats
- `POST /tags/{clientId}/{subscriberId}` / `POST /tag-rules/{clientId}` — lead tags + tag-triggered AI

See `MOCHI-PARITY.md` for the full feature map (smart escalation, away mode, A/B testing, distribution, tags, hard rules) and request/response shapes.

---

## DEPLOYMENT

The project auto-deploys to Railway on every push to `main`. Make sure all env vars are set on the Railway service.

To add the Supabase schema:
1. Go to Supabase → SQL Editor
2. Paste contents of `supabase-setup.sql`
3. Run

---

## COMMON REQUESTS

**"Help me add a new client"** → Walk them through the client intake questions above, create the JSON file

**"The bot is saying X wrong"** → Ask what exactly it said, then edit the relevant field in their client config

**"How do I test it?"** → Point them to the demo endpoint or Instagram DM test

**"How do I see what's happening"** → Railway logs + Supabase conversations table

**"I want the bot to do X differently"** → Ask if it's for all clients (edit `src/prompt.ts`) or just one (edit their config's `customInstructions`)

**"My Instagram token expired"** → Walk them through the token extension process in ONBOARDING.md Phase 3E

**"How does the learning loop work"** → Explain: conversations get logged to Supabase, `/research/run` analyzes them, insights go into `research/learnings.json`, system prompt auto-loads them on next conversation

---

## WHAT NOT TO DO

- Don't edit `src/prompt.ts` unless the user is changing behavior for ALL clients
- Don't commit `.env` files (there's a `.gitignore`)
- Don't paste API keys in git commits
- Don't remove the rate limiter or junk filter (they protect the IG 200/hr limit)
- Don't send the bot full paragraphs (the system is built for short DMs)
- Don't break the one-question rule in the prompt

---

## DOCS TO REFERENCE

- `FORK-SETUP.md` — setting up a new instance from scratch
- `ONBOARDING.md` — full onboarding guide with Meta setup
- `CLIENT-INTAKE.md` — intake form to send to clients
- `ONBOARDING-DIAGRAM.md` — visual flowcharts
- `research/program.md` — what the autoresearcher optimizes for
