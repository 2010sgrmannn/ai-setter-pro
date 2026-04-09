# Running Your Own AI Setter Pro Instance

This guide is for setting up your own fork of AI Setter Pro so you can run the bot for your own clients.

---

## WHAT YOU GET

A full fork of the bot brain — every prompt, every rule, every framework. You deploy your own instance, add your own clients, and keep 100% of what you charge.

---

## WHAT YOU NEED (Accounts)

| Service | Purpose | Cost |
|---|---|---|
| **GitHub** | Host your fork of the code | Free |
| **Anthropic Console** | Claude API key (Sonnet + Haiku) | Pay per use (~$10-15/mo per client) |
| **Supabase** | Database for conversations + learning | Free tier works |
| **Railway** | Hosts your server | $5/mo |
| **ElevenLabs** (optional) | Voice cloning for voice notes | $5-22/mo |
| **Meta Developer Account** | Instagram Graph API access | Free |

Total minimum: **~$15/mo + per-client API usage**

---

## STEP 1 — Fork the Repo

1. Go to the AI Setter Pro repo on GitHub
2. Click "Fork" in the top right
3. Choose your own GitHub account
4. You now own `yourusername/ai-setter-pro`

---

## STEP 2 — Clone Locally (Optional but Recommended)

```bash
git clone https://github.com/yourusername/ai-setter-pro.git
cd ai-setter-pro
npm install
```

This lets you test changes locally before pushing to production.

---

## STEP 3 — Get Your API Keys

### Anthropic
1. Go to https://console.anthropic.com
2. Sign up and add billing
3. Create API key → copy it (`sk-ant-...`)

### Supabase
1. Go to https://supabase.com and create a project
2. Name it `ai-setter`
3. Once it's created:
   - Copy the **Project URL** (from Settings → API)
   - Copy the **service_role** key (from Settings → API → Project API keys)
4. Go to SQL Editor → paste the contents of `supabase-setup.sql` → Run

### ElevenLabs (optional)
1. Go to https://elevenlabs.io
2. Sign up for the $22/mo plan (allows voice cloning)
3. Copy the API key from Profile → API

---

## STEP 4 — Deploy to Railway

1. Go to https://railway.app → New Project → Deploy from GitHub repo
2. Select your fork (`yourusername/ai-setter-pro`)
3. Add these environment variables in Railway → Variables:

```
ANTHROPIC_API_KEY=sk-ant-...
BASE_URL=https://your-app.up.railway.app
WEBHOOK_VERIFY_TOKEN=pick-any-string
SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_SERVICE_KEY=eyJ...
ELEVENLABS_API_KEY=sk_...   (only if using voice)
```

4. Railway auto-deploys on every git push
5. Once deployed, test: `curl https://your-app.up.railway.app/health` → should return `{"status":"ok"}`

---

## STEP 5 — Onboard Your First Client

Follow these docs in order:

1. **`CLIENT-INTAKE.md`** — send to the client, they fill it out
2. **`ONBOARDING.md`** — Meta app setup, config file, testing
3. **`ONBOARDING-DIAGRAM.md`** — visual flowcharts of how the system works

Summary:
1. Get info from client (intake form)
2. Set up their Meta Developer App (screenshare with them)
3. Create `clients/clientname.json` with their config
4. Push to GitHub → Railway auto-deploys
5. Test with your own Instagram first
6. Go live

---

## STEP 6 — Keep Your Fork Updated (Optional)

When the main AI Setter Pro repo gets updates (new features, bug fixes), you can pull them into your fork.

**One-time setup:**
```bash
git remote add upstream https://github.com/2010sgrmannn/ai-setter-pro.git
```

**Pull latest updates whenever you want:**
```bash
git fetch upstream
git merge upstream/main
git push origin main
```

Railway will auto-deploy the updates.

---

## STEP 7 — Customize for Your Brand (Optional)

You can rebrand the bot however you want. Things you might change:

- **`src/prompt.ts`** — adjust the setter framework if you have your own sales methodology
- **`clients/example.json`** — your default template for new clients
- **`research/program.md`** — your own research goals for the autoresearcher
- **Demo app** (AI-SETTER-DEMO repo) — change the headline, colors, branding on the demo page

The bot brain is entirely in `src/prompt.ts` + the client JSON files. Everything else (filters, scoring, delays, voice strategy) is infrastructure that should just work out of the box.

---

## HOW THE BOT WORKS (Quick Overview)

Read these in order to understand what you're deploying:

1. **`ONBOARDING-DIAGRAM.md`** — all the flowcharts
2. **`src/prompt.ts`** — the actual brain (setter framework + rules)
3. **`src/phase.ts`** — phase detection + strategic delays
4. **`src/filter.ts`** — 3-tier junk filter + Haiku lead scoring
5. **`src/rate-limiter.ts`** — 200 DM/hr protection
6. **`src/follow-up.ts`** — ghosted lead recovery
7. **`src/researcher.ts`** — autoresearcher learning loop

---

## PER-CLIENT COSTS

For a client getting 20 DMs/day:

- Claude Sonnet: ~$9/mo
- Claude Haiku: ~$0.05/mo
- ElevenLabs (voice): $5-22/mo
- **Total: ~$15-30/mo per client**

Charge them whatever you want. Most people charge $500-2000/mo per client for a service like this.

---

## MULTIPLE CLIENTS ON ONE INSTANCE

One Railway deployment handles unlimited clients. Each client is just a JSON file in `clients/`. They share the same:
- Server
- Anthropic API key
- ElevenLabs key (voice IDs are per-client though)
- Supabase database (conversations are tagged by `client_id`)

But each client has their own:
- Instagram access token
- Facebook app
- Personality, offers, objections, links

Add a new client → create `clients/newclient.json` → push to GitHub → Railway auto-deploys → done.

---

## SUPPORT

If something breaks, check:

1. **Railway logs** — Deployments → View Logs
2. **Health check** — `GET /health` should return status ok
3. **Supabase conversations table** — is data flowing in?
4. **Meta webhook** — is it still verified? Tokens expire every 60 days.

---

## CHECKLIST BEFORE GOING LIVE

- [ ] Repo forked
- [ ] All env vars set on Railway
- [ ] Supabase tables created (run `supabase-setup.sql`)
- [ ] Health check returns ok
- [ ] First client config in `clients/`
- [ ] Meta app created for that client
- [ ] Access token extended to 60 days
- [ ] Webhook URL verified
- [ ] Tested from your own Instagram
- [ ] Booking link works
- [ ] Supabase is logging conversations
- [ ] Set calendar reminder for token refresh (55 days)
