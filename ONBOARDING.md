# Client Onboarding Guide — AI Setter Pro

Full step-by-step process to set up a new client from scratch.

---

## TOOLS & INFRASTRUCTURE NEEDED

Set these up once. They're shared across all clients.

### Required Accounts & Services

| Tool | What It Does | Cost | Link |
|------|-------------|------|------|
| **Anthropic (Claude API)** | AI brain — generates all replies | ~$3-5/1K conversations | https://console.anthropic.com |
| **ElevenLabs** | Voice cloning + text-to-speech | $5/mo starter, $22/mo for more voices | https://elevenlabs.io |
| **ManyChat** (per client) | Instagram DM automation, triggers, sends text replies | Free tier works, Pro $15/mo per client | https://manychat.com |
| **Meta Developer Account** | Instagram Graph API access for voice notes | Free | https://developers.facebook.com |
| **Railway** | Server hosting (runs the webhook + AI) | $5/mo starter | https://railway.app |
| **Ngrok** | Tunneling for local development/testing | Free tier works | https://ngrok.com |
| **GitHub** | Code storage, deploy to Railway | Free | https://github.com |

### Optional But Recommended

| Tool | What It Does | Cost | Link |
|------|-------------|------|------|
| **Airtable** | Dashboard to track leads, conversations, KPIs per client | Free tier works | https://airtable.com |
| **Google Sheets** | Simpler alternative to Airtable for KPI tracking | Free | https://sheets.google.com |
| **BetterStack / Logtail** | Server logs, error alerts, uptime monitoring | Free tier works | https://betterstack.com |
| **Crisp / Intercom** | Live chat override — human can take over from AI mid-convo | Varies | https://crisp.chat |

### Server Requirements

- **Node.js** v18+
- **ffmpeg** installed (for audio conversion)
- **npm** or **yarn**
- At least 512MB RAM, 1 vCPU (Railway starter plan is fine)

---

## HOSTING & DEPLOYMENT

### Recommended: Railway

1. Push your code to GitHub
2. Go to https://railway.app → New Project → Deploy from GitHub repo
3. Add environment variables:
   - `PORT` = 3001
   - `BASE_URL` = your Railway public URL (e.g. `https://ai-setter-pro-production.up.railway.app`)
   - `ANTHROPIC_API_KEY` = your key
   - `ELEVENLABS_API_KEY` = your key
4. Railway auto-deploys on every git push
5. Your webhook URLs become: `https://your-railway-url.up.railway.app/webhook/clientname`

### Alternative: DigitalOcean VPS ($6/mo)

1. Create a Ubuntu droplet
2. Install Node.js, ffmpeg, nginx
3. Clone repo, `npm install`, `npm run build`
4. Run with PM2: `pm2 start dist/server.js --name ai-setter`
5. Set up nginx reverse proxy with Let's Encrypt SSL
6. Webhook URL: `https://your-domain.com/webhook/clientname`

### For Testing: Ngrok (local only)

1. Run server locally: `npm run dev`
2. Run ngrok: `ngrok http 3001`
3. Use the ngrok URL as webhook — changes every restart on free tier

---

## KPI TRACKING & CONVERSATION MONITORING

### Option A: Airtable Dashboard (Recommended)

Set up an Airtable base with these tables:

**Table: Conversations**

| Field | Type |
|-------|------|
| Client | Single Select (client names) |
| Subscriber ID | Text |
| First Name | Text |
| Started At | Date |
| Messages Count | Number |
| Last Intent | Single Select (casual, venting, ready_to_book, etc.) |
| Voice Notes Sent | Number |
| Booking Link Shown | Checkbox |
| Booked Call | Checkbox |
| Revenue | Currency |
| Notes | Long Text |

**Table: Daily Stats**

| Field | Type |
|-------|------|
| Date | Date |
| Client | Single Select |
| Total DMs Received | Number |
| Hot Leads | Number |
| Potential Leads | Number |
| Casual Messages | Number |
| Voice Notes Sent | Number |
| Booking Links Shown | Number |
| Calls Booked | Number |
| Conversion Rate | Formula: Calls Booked / Hot Leads |

To connect: add a webhook call in the server that logs each conversation to Airtable after it completes. (Future feature to build.)

### Option B: Google Sheets (Simpler)

Use Google Sheets API or a Zapier/Make integration:
- ManyChat can send data to Google Sheets via Zapier when custom fields change
- Set up a sheet per client with columns: Date, Name, Intent, Messages, Booked Y/N

### Option C: Server Logs + Manual Review

The server already logs everything:
- Every message received + category (casual/potential/hot)
- Every Claude response + intent
- Every voice note sent
- Every booking link shown

For production, pipe logs to **BetterStack/Logtail** for searchable, filterable logs with alerts:
1. Sign up at https://betterstack.com
2. Create a source, get the token
3. Add the Winston transport to logger.ts
4. Set up alerts for errors, high usage, etc.

### Conversation History

All conversations are stored as JSON files:
```
history/
  clientname/
    subscriber123.json
    subscriber456.json
```

To review a conversation:
```bash
cat history/clientname/subscriberId.json | python3 -m json.tool
```

For a proper review UI, build a simple admin page (future feature) or export to Airtable.

---

## KPIs TO TRACK

| KPI | What It Means | Target |
|-----|--------------|--------|
| **Response Rate** | % of DMs that get a reply (should be ~100%) | 100% |
| **Hot Lead Rate** | % of conversations classified as "hot" | 15-30% |
| **Voice Note Rate** | % of hot leads that get a voice note | 60-80% |
| **Booking Link Shown Rate** | % of hot leads that reach the pitch | 40-60% |
| **Booking Rate** | % of booking links shown that result in a booked call | 20-40% |
| **Cost Per Conversation** | Claude API + ElevenLabs cost per conversation | $0.02-0.10 |
| **Revenue Per Conversation** | Client's offer price x booking rate | Varies |
| **Time to Pitch** | Average messages before the offer is mentioned | 5-7 messages |
| **Conversation Length** | Average messages per conversation | 8-15 |

---

## PHASE 1: Collect Info From Client

Get these from the client before starting anything:

- [ ] Their full name (how they want to be addressed in DMs)
- [ ] Brand name
- [ ] Instagram business account username
- [ ] Facebook Page connected to that Instagram account
- [ ] Login credentials for their Facebook/Instagram (or do it on a screenshare with them)
- [ ] Voice sample (at least 1-2 minutes of them talking naturally — voice notes work best)
- [ ] Their offer(s): name, price, duration, what's included, booking link
- [ ] How many spots they have per month
- [ ] Their target audience description
- [ ] 3-5 social proof stories / testimonials
- [ ] Common objections they hear and how they handle them
- [ ] Their personality / tone (casual, professional, spiritual, etc.)
- [ ] Whether they want lowercase DMs, emojis, etc.

---

## PHASE 2: Clone Their Voice (ElevenLabs)

1. Go to https://elevenlabs.io/voice-cloning
2. Click "Add Generative or Cloned Voice" → "Instant Voice Cloning"
3. Upload their voice sample (minimum 1 min, ideally 3+ min of clean audio)
4. Name it: `clientname-setter`
5. Click "Add Voice"
6. Copy the **Voice ID** from the voice settings page
7. Test it in the ElevenLabs playground to make sure it sounds right
8. Adjust stability/similarity if needed:
   - Stability 0.3-0.5 = more expressive (good for coaches)
   - Stability 0.7+ = more consistent (good for professional tone)
   - Similarity 0.7-0.85 = sweet spot for most voices

Save the Voice ID — you'll need it for the client config.

---

## PHASE 3: Set Up Meta Developer App + Instagram API

This gives us the access token to send voice notes on Instagram DMs.

### 3A: Create Meta Developer Account (if client doesn't have one)

1. Log into Facebook as the client (or the account that OWNS the Facebook Page)
2. Go to https://developers.facebook.com/apps
3. If prompted, click "Get Started" and accept the developer terms
4. Click "Create App"
5. Choose "Other" or "Business" as app type
6. Name it: `AI Setter - ClientName`
7. Select the client's Business Account if prompted
8. Click "Create App"

### 3B: Add Instagram Messaging Use Case

1. In the app dashboard, click "Add use case" or "Add product"
2. Filter by "Business messaging"
3. Check "Manage messaging & content on Instagram"
4. Click Next / Create

### 3C: Verify Permissions Are Enabled

1. Go to left sidebar → "Permissions and features" (or the Instagram API section)
2. Confirm these permissions are listed:
   - `instagram_business_basic`
   - `instagram_business_manage_messages`
   - `instagram_manage_comments`
   - `public_profile`
3. If any are missing, click "Request" to add them

### 3D: Add Instagram Tester

1. Left sidebar → "App Roles" → "Roles"
2. Click "Add Instagram Testers"
3. Enter the client's Instagram username
4. Client must accept the invite:
   - Instagram app → Settings → Website permissions → Tester invites → Accept
   - OR: Instagram web → Settings → Apps and websites → Tester invites

### 3E: Generate Access Token

1. Left sidebar → "Instagram API" → "API setup with Instagram login"
2. Step 1 (permissions) should already be green
3. Step 2: Click "Add account"
4. It will open an Instagram login popup — log in with the client's Instagram account
5. Authorize the app
6. Copy the **Access Token** (it's shown only once!)
7. Also copy the **Instagram Account ID** (shown next to the username, looks like `17841403262235126`)

Save both — you'll need them for the client config.

### 3F: Token Expiry

The token generated above is a short-lived token (valid ~1 hour). For production:

1. Go to Graph API Explorer: https://developers.facebook.com/tools/explorer/
2. Paste the short-lived token
3. Click "i" (info) icon next to the token
4. Click "Open in Access Token Tool"
5. Click "Extend Access Token" — this gives you a 60-day token
6. For permanent tokens: set up a token refresh endpoint in the server (future improvement)

IMPORTANT: You will need to refresh the token before it expires. Set a reminder.

---

## PHASE 4: Set Up ManyChat

### 4A: Create ManyChat Account

1. Go to https://manychat.com
2. Sign up / log in
3. Connect the client's Instagram business account
4. This requires the Facebook Page to be connected to the Instagram account

### 4B: Create Custom Fields

Go to Settings → Custom Fields → Create these:

| Field Name | Type |
|-----------|------|
| reply_1 | Text |
| reply_2 | Text |
| reply_3 | Text |
| reply_4 | Text |
| reply_5 | Text |
| last_intent | Text |
| show_booking | Text |

### 4C: Get ManyChat API Key (optional, for future use)

1. Settings → API
2. Copy the API Key

### 4D: Build the Automation Flow

1. Go to Automations → New Automation
2. Set trigger: "User sends a message"
   - You can set keyword triggers or leave it open for all messages

3. Add step: **Actions → External Request**
   - Request Type: POST
   - Request URL: `https://your-domain.com/webhook/clientid`
   - Headers: Content-Type: application/json
   - Body:
   ```json
   {
     "subscriber_id": "{{Contact Id}}",
     "first_name": "{{First Name}}",
     "last_name": "{{Last Name}}",
     "last_input_text": "{{Last Text Input}}",
     "ig_scoped_id": "{{IG User ID}}"
   }
   ```
   - Response Mapping tab:
     - `$.reply_1` → reply_1
     - `$.reply_2` → reply_2
     - `$.reply_3` → reply_3
     - `$.reply_4` → reply_4
     - `$.reply_5` → reply_5
     - `$.intent` → last_intent
     - `$.show_booking` → show_booking

4. Add step: **Instagram → Send Message**
   - Text: `{{reply_1}}`

5. Add step: **Condition**
   - reply_2 isn't `__skip__`
   - YES → Send Message with typing delay (5 sec) → `{{reply_2}}`
   - NO → continue

6. Repeat condition + send for reply_3, reply_4, reply_5

7. Add step: **Condition** (after all replies)
   - show_booking is `true`
   - YES → Send Message with booking button/link
   - NO → end

8. Publish the flow

### 4E: Finding the IG Scoped ID (ig_scoped_id)

The `ig_scoped_id` is needed for voice notes via Meta Graph API. In ManyChat:
- It's the Instagram-scoped user ID
- Look for a system field called "IG User ID" or similar in ManyChat's contact fields
- If ManyChat doesn't expose it directly, you can get it from the Meta Graph API conversations endpoint using the access token

Alternative: On first message, the server can call the Instagram API to look up the IGSID from the conversation, cache it, and use it for future voice notes.

---

## PHASE 5: Create the Client Config File

1. Copy the example config:
   ```bash
   cp clients/example.json clients/clientname.json
   ```

2. Edit `clients/clientname.json` and fill in ALL fields:

```json
{
  "id": "clientname",
  "name": "Their First Name",
  "brand": "Their Brand Name",
  "personality": "Describe how they talk. Are they casual? Professional? Spiritual? Funny? Direct? Gentle? Write 2-3 sentences describing their vibe as if you're telling someone how to impersonate them in a DM.",

  "voice": {
    "elevenLabsVoiceId": "VOICE_ID_FROM_PHASE_2",
    "stability": 0.5,
    "similarityBoost": 0.75,
    "style": 0.3
  },

  "instagram": {
    "accessToken": "TOKEN_FROM_PHASE_3E",
    "accountId": "ACCOUNT_ID_FROM_PHASE_3E"
  },

  "offers": [
    {
      "name": "Offer Name",
      "price": "$X",
      "duration": "X minutes",
      "description": "What happens on the call/in the program. Be specific.",
      "bookingUrl": "https://their-booking-link.com",
      "spotsPerMonth": 5,
      "spotsBooked": 3,
      "sellingPoints": [
        "First selling point — what makes this different",
        "Second selling point — a result clients get",
        "Third selling point — why now"
      ]
    }
  ],

  "audience": "Describe who their ideal client is. What problems do they have? What are they struggling with? Be specific.",

  "socialProof": [
    "Story about a client who got results",
    "Another testimonial or case study",
    "A third one for variety"
  ],

  "objectionHandling": {
    "It's too expensive": "Their natural response to this objection",
    "I need to think about it": "Their response",
    "I'm not sure it's for me": "Their response",
    "Does this actually work?": "Their response"
  },

  "bookingUrl": "https://their-booking-link.com",

  "rules": {
    "maxSentencesPerMessage": 3,
    "lowercase": true,
    "useEmojis": false,
    "maxWordsPerPart": 15
  }
}
```

3. Test the config loads:
   ```bash
   curl http://localhost:3001/health
   ```
   Should show your client in the list.

---

## PHASE 6: Deploy & Connect

### 6A: Server Setup

For production, deploy the server to a cloud provider:

**Option A — Railway (easiest)**
1. Push code to GitHub
2. Go to https://railway.app
3. New Project → Deploy from GitHub
4. Add environment variables from .env
5. Railway gives you a public URL

**Option B — DigitalOcean / VPS**
1. SSH into server
2. Clone repo, npm install, npm run build
3. Use PM2 to keep it running: `pm2 start dist/server.js`
4. Set up nginx reverse proxy with SSL

**Option C — ngrok (testing only)**
1. Run server locally: `npm run dev`
2. Run ngrok: `ngrok http 3001`
3. Use the ngrok URL as your webhook

### 6B: Update ManyChat Webhook URL

Replace the webhook URL in ManyChat External Request with:
```
https://your-production-domain.com/webhook/clientname
```

### 6C: Update BASE_URL in .env

Set `BASE_URL` to your production domain so audio files are publicly accessible:
```
BASE_URL=https://your-production-domain.com
```

---

## PHASE 7: Test Everything

### Test 1: Text Flow
1. Send a casual message ("love your content") from a test account
2. Verify you get a casual reply back
3. Send an emotional message ("I'm so confused about this guy")
4. Verify Claude responds with a relevant, personalized reply

### Test 2: Voice Notes
1. Send a long emotional message to trigger voice
2. Check if a voice note arrives BEFORE the text replies
3. Continue the conversation until the AI pitches the offer
4. Verify voice note is sent at the pitch moment

### Test 3: Booking Flow
1. When AI asks "want me to send you the link?"
2. Reply "yes"
3. Verify booking link/button appears

### Test 4: Edge Cases
- Send just an emoji
- Send a very long paragraph
- Ask "are you a bot?"
- Say "not interested"
- Say "how much does it cost?"

---

## PHASE 8: Go Live

1. Remove test triggers (if any keyword restrictions were set)
2. Set ManyChat trigger to fire on all incoming messages
3. Monitor the first 10-20 conversations in ManyChat Live Chat
4. Adjust the client config personality/offers if the AI sounds off
5. Use `/reload/clientname` endpoint to refresh config without restarting

---

## MAINTENANCE

### Token Refresh
- Instagram access tokens expire after 60 days
- Set a calendar reminder to refresh before expiry
- Update the token in `clients/clientname.json`
- Hit `/reload/clientname` to apply

### Updating Offers
- Edit `clients/clientname.json` → change offers, pricing, spots
- Hit `/reload/clientname`
- No restart needed

### Updating Voice
- Upload new voice sample to ElevenLabs
- Update `elevenLabsVoiceId` in client config
- Hit `/reload/clientname`

### Adding a Second Client
- Repeat this entire guide from Phase 1
- Each client gets their own JSON file and webhook URL
- They all share the same server and Anthropic/ElevenLabs API keys

---

## QUICK REFERENCE

| What | Where |
|------|-------|
| Client config | `clients/clientname.json` |
| Webhook URL | `https://domain.com/webhook/clientname` |
| Reload config | `POST /reload/clientname` |
| Reset conversation | `POST /reset/clientname/subscriberId` |
| Health check | `GET /health` |
| Server logs | Console output |
| Audio files | `audio/` directory (auto-cleaned hourly) |
| Conversation history | `history/clientname/subscriberId.json` |
