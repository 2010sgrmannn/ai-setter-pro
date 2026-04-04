# Session Context — AI Setter Pro

Paste this at the start of a new Claude Code session to restore full context.

---

## What We're Building

Two projects on the desktop:

### 1. `AI SETTER` (original, for João/Inside His Mind)
- Single-client Instagram DM AI setter for relationship coaching
- Uses ManyChat + Anthropic Claude + ElevenLabs
- Located: `/Users/paulleahu/Desktop/AI SETTER`
- Status: Working, deployed via ngrok

### 2. `AI-SETTER-PRO` (multi-client, plug-and-play)
- Multi-client AI setter framework — onboard any coach/business with just a JSON config
- No ManyChat — uses Instagram Graph API directly for text + voice notes
- Located: `/Users/paulleahu/Desktop/AI-SETTER-PRO`
- GitHub: https://github.com/2010sgrmannn/ai-setter-pro (private)
- Status: Working locally, not yet deployed to Railway

### 3. `AI-SETTER-DEMO` (interactive demo website)
- React app with iPhone mockup where visitors chat with the real AI
- Connects to AI-SETTER-PRO's `/demo/:clientId` endpoint
- Located: `/Users/paulleahu/Desktop/AI-SETTER-DEMO`
- GitHub: https://github.com/2010sgrmannn/ai-setter-demo (private)
- Status: Working locally on port 5174, not yet deployed to Vercel

---

## Architecture (AI-SETTER-PRO)

- **Server**: Express.js, receives Instagram DMs via Meta webhook OR demo requests from website
- **AI**: Claude Sonnet via Anthropic API generates all replies
- **Voice**: ElevenLabs TTS → ffmpeg MP3→MP4 → Instagram Graph API sends voice notes
- **Client configs**: JSON files in `clients/` folder — each client has personality, offers, qualification questions, objections, social proof, links, custom instructions
- **Prompt**: Built dynamically from client config — `src/prompt.ts` assembles sections. Universal setter framework (acknowledge → dig deeper → validate → pitch → close) baked into prompt, not hardcoded
- **Suggestions**: Claude generates 3 contextual suggested replies appended as `[SUGGESTIONS]` line, parsed out before sending

## Key Endpoints
- `POST /webhook` — Meta Instagram webhook (receives DMs)
- `GET /webhook` — Meta webhook verification
- `POST /demo/:clientId` — Demo chat for website widget
- `POST /reload/:clientId` — Hot-reload client config
- `POST /reset/:clientId/:subscriberId` — Clear conversation history

## Current Client Config (`clients/example.json`)
- "Alex" from "Elite Closers" — business coaching/scaling outreach setter
- Books calls via Calendly
- Qualification: business type, revenue, bottleneck, coachability

## What Was Working On
- Fixing over-validation in AI responses (bot was complimenting too much, now limited to one acknowledgment per reply)
- AI-generated suggested replies (Claude creates 3 realistic reply options based on what it just asked)
- Demo site suggested replies update dynamically after each AI response

## Pending / Next Steps
- Deploy AI-SETTER-PRO to Railway
- Deploy AI-SETTER-DEMO to Vercel (needs `VITE_API_URL` and `VITE_CLIENT_ID` env vars)
- Set up Meta webhook for real Instagram DM receiving (need callback URL + verify token)
- Build IGSID lookup (get Instagram-scoped user ID from Meta conversations API on first message)
- Test full flow: real IG DM → AI response + voice note
- Design improvements on the demo site
- Token refresh system for Instagram access tokens (expire every 60 days)
- Airtable integration for KPI tracking (optional)

## Credentials (in .env files, not committed)
- Anthropic API key in AI-SETTER-PRO/.env
- ElevenLabs API key in AI-SETTER-PRO/.env
- Instagram access token for paulleahu test account: starts with `IGAASvbE4zC79B...`
- Instagram account ID for paulleahu: `17841403262235126`
- ManyChat API key (test account): `4663175:d5124d8d7f09ae919ee726ff48af1dcd`
- Meta App: "AI Setter" on developers.facebook.com

## SOPs Given
- Bot Set → VLD Bucket → PLD Bucket framework (qualification script with email capture, time/pain questions, validation, pitch, link drop, follow-ups)
- Jeremy Haynes lead quality methodology (fit/intent/timing, AI qualification, zero-party data, lead scoring)
- These inform the setter framework but are NOT followed rigidly — each client configures their own flow

## Key Files
- `src/prompt.ts` — builds system prompt from client config (the core of everything)
- `src/conversation.ts` — handles messages, history, voice strategy, intent classification
- `src/server.ts` — Express routes, webhook handling, demo endpoint, suggestions
- `src/instagram.ts` — Graph API: send text, audio, typing indicators
- `src/elevenlabs.ts` — TTS with per-client voice, MP3→MP4 conversion
- `src/clients.ts` — loads/caches/indexes client configs from JSON files
- `src/types.ts` — ClientConfig interface (flexible playbook), WebhookPayload, ConversationResult
- `clients/example.json` — example client config (currently "Alex" business setter)
- `ONBOARDING.md` — full 8-phase onboarding guide
- `ONBOARDING-DIAGRAM.md` — mermaid flowcharts
