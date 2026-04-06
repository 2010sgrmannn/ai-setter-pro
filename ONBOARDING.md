# AI Setter Pro — Setup Guide

Complete setup from scratch. No ManyChat needed — the system connects directly to Instagram's Graph API.

---

## WHAT YOU NEED

### Required

| Tool | Purpose | Cost |
|------|---------|------|
| **Anthropic (Claude API)** | AI brain that generates all replies | ~$3-5/1K conversations |
| **Meta Developer App** | Instagram Graph API access for DMs + voice notes | Free |
| **Railway** | Hosts the server | $5/mo |
| **GitHub** | Code repo, auto-deploys to Railway | Free |

### Optional

| Tool | Purpose | Cost |
|------|---------|------|
| **ElevenLabs** | Voice cloning for voice notes | $5-22/mo |
| **ffmpeg** | Audio conversion (needed if using voice notes) | Free |

---

## PHASE 1: Collect Info From Client

Get all of this before starting:

- [ ] Full name (how they want to be addressed in DMs)
- [ ] Brand name
- [ ] Instagram business account username
- [ ] Facebook Page connected to that Instagram
- [ ] Voice sample (1-2 min of natural talking — skip if not using voice notes)
- [ ] Their offer(s): name, price, what's included, booking link
- [ ] How many spots they have
- [ ] Target audience description
- [ ] 3-5 social proof stories / testimonials
- [ ] Common objections and how they handle them
- [ ] Personality / tone (casual, professional, spiritual, etc.)
- [ ] Preferences: lowercase DMs? emojis? capitalization style?

---

## PHASE 2: Clone Their Voice (Optional)

Skip this if not using voice notes.

1. Go to https://elevenlabs.io/voice-cloning
2. Click "Add Voice" > "Instant Voice Cloning"
3. Upload their voice sample (minimum 1 min, ideally 3+ min clean audio)
4. Name it: `clientname-setter`
5. Copy the **Voice ID** from voice settings
6. Test in the playground, adjust:
   - Stability 0.3-0.5 = more expressive (coaches, personalities)
   - Stability 0.7+ = more consistent (professional tone)
   - Similarity 0.7-0.85 = sweet spot

Save the Voice ID.

---

## PHASE 3: Set Up Meta Developer App

This gives you the access token and webhook for Instagram DMs.

### 3A: Create the App

1. Log into Facebook as the client (or screenshare with them)
2. Go to https://developers.facebook.com/apps
3. Click "Create App"
4. Choose "Business" as app type
5. Name it: `AI Setter - ClientName`
6. Click "Create App"

### 3B: Add Instagram Messaging

1. In the app dashboard, click "Add use case" or "Add product"
2. Select "Manage messaging & content on Instagram"
3. Click Next / Create

### 3C: Verify Permissions

Go to "Permissions and features" and confirm these are enabled:

- `instagram_business_basic`
- `instagram_business_manage_messages`

### 3D: Add Instagram Tester

1. App Roles > Roles > "Add Instagram Testers"
2. Enter the client's Instagram username
3. Client accepts the invite:
   - Instagram > Settings > Website permissions > Tester invites > Accept

### 3E: Generate Access Token

1. Instagram API > API setup with Instagram login
2. Click "Add account"
3. Log in with the client's Instagram in the popup
4. Authorize the app
5. Copy the **Access Token** and **Instagram Account ID**

### 3F: Set Up Webhook

1. In the Meta app dashboard, go to "Webhooks" or "Instagram API" > Webhooks
2. Callback URL: `https://your-railway-url.up.railway.app/webhook`
3. Verify Token: `ai-setter-pro-verify` (or whatever you set in `WEBHOOK_VERIFY_TOKEN`)
4. Subscribe to: `messages`

Now Instagram will POST every incoming DM to your server.

### 3G: Extend Token (Important)

The token from step 3E is short-lived (~1 hour). Extend it:

1. Go to https://developers.facebook.com/tools/explorer/
2. Paste the token
3. Click "i" (info) > "Open in Access Token Tool"
4. Click "Extend Access Token" — gives you 60 days
5. **Set a calendar reminder to refresh before it expires**

---

## PHASE 4: Create the Client Config

1. Copy the example:
   ```bash
   cp clients/example.json clients/clientname.json
   ```

2. Edit `clients/clientname.json`:

```json
{
  "id": "clientname",
  "name": "Their First Name",
  "brand": "Their Brand Name",
  "personality": "How they talk. Casual? Direct? Funny? Write it like you're telling someone how to impersonate them in a DM.",

  "audience": "Who they help. What problems those people have. Be specific.",

  "offers": [
    {
      "name": "Offer Name",
      "price": "discussed on call",
      "description": "What the offer includes and what results people get.",
      "link": "https://their-booking-link.com",
      "spotsAvailable": "limited spots",
      "whenToOffer": "After they've opened up about their situation",
      "sellingPoints": [
        "first selling point",
        "second selling point",
        "third selling point"
      ]
    }
  ],

  "qualification": [
    "What to find out before pitching — question 1",
    "Question 2",
    "Question 3",
    "Question 4"
  ],

  "objections": {
    "how much is it": "their natural response",
    "I need to think about it": "their response",
    "I've been burned before": "their response"
  },

  "socialProof": [
    "story about a client who got results",
    "another testimonial",
    "a third one"
  ],

  "links": {
    "booking": {
      "url": "https://their-booking-link.com",
      "description": "free strategy call"
    }
  },

  "voice": {
    "elevenLabsVoiceId": "VOICE_ID_FROM_PHASE_2",
    "stability": 0.5,
    "similarityBoost": 0.75,
    "style": 0.3
  },

  "instagram": {
    "accessToken": "TOKEN_FROM_PHASE_3",
    "accountId": "ACCOUNT_ID_FROM_PHASE_3"
  },

  "rules": {
    "maxSentencesPerMessage": 2,
    "lowercase": true,
    "useEmojis": false,
    "maxWordsPerPart": 12
  }
}
```

3. If not using voice notes, omit the `voice` section entirely.

4. Verify it loads:
   ```bash
   curl http://localhost:3001/health
   ```
   Your client should appear in the list.

---

## PHASE 5: Deploy

### Railway (Recommended)

1. Push code to GitHub
2. Go to https://railway.app > New Project > Deploy from GitHub
3. Add environment variables:
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ELEVENLABS_API_KEY=sk_...        (only if using voice)
   BASE_URL=https://your-app.up.railway.app
   WEBHOOK_VERIFY_TOKEN=ai-setter-pro-verify
   ```
4. Railway auto-deploys on every git push
5. Your webhook URL is: `https://your-app.up.railway.app/webhook`

### For Testing: Ngrok

1. Run server locally: `npx tsx src/server.ts`
2. In another terminal: `ngrok http 3001`
3. Use the ngrok URL as webhook in Meta app

---

## PHASE 6: Test Everything

### Test 1: Basic Conversation
1. DM the client's Instagram from a test account
2. Say something like "hey I saw your content"
3. Verify you get an AI reply within a few seconds

### Test 2: Qualification Flow
1. Continue the conversation — answer the AI's questions
2. Verify it asks one question at a time
3. Verify it stays on topic for the client's niche

### Test 3: Booking Flow
1. Keep going until the AI pitches the offer
2. Say "yeah send me the link"
3. Verify the booking link gets sent

### Test 4: Voice Notes (if enabled)
1. Send an emotional message early to trigger empathy voice
2. Continue until the AI pitches — should send voice note at pitch moment

### Test 5: Edge Cases
- Send just an emoji (should be ignored for new convos)
- Reply to a story (should be ignored)
- Ask "are you a bot?"
- Say "not interested"
- Say "how much does it cost?"
- Send two messages fast (should get one combined reply)

### Test 6: Junk Filter
- Send "lol" or "🔥" from a new account — should NOT get a reply
- Then send a real message — should get a reply
- Once in a conversation, "lol" SHOULD get a reply (it's mid-convo)

---

## PHASE 7: Go Live

1. Remove any trigger keyword restrictions (unless you want them)
2. Monitor the first 10-20 conversations
3. Adjust personality/offers if the AI sounds off
4. Use `POST /reload/clientname` to refresh config without restarting

---

## MAINTENANCE

### Token Refresh
- Instagram tokens expire after 60 days
- Set a calendar reminder
- Update `accessToken` in `clients/clientname.json`
- Hit `POST /reload/clientname`

### Updating Offers / Personality
- Edit `clients/clientname.json`
- Hit `POST /reload/clientname`
- No restart needed

### Updating Voice
- Upload new sample to ElevenLabs
- Update `elevenLabsVoiceId` in client config
- Hit `POST /reload/clientname`

### Adding Another Client
- Repeat from Phase 1
- Each client gets their own JSON file
- They all share the same server and API keys

---

## WHAT THE SYSTEM DOES AUTOMATICALLY

- **Junk filter**: Ignores story replies, emoji reactions, "lol", "hey" from new accounts — saves the 200 msg/hr IG rate limit
- **Debounce**: If someone sends 2+ messages fast, combines them and replies once (no spam)
- **Profile lookup**: Fetches their IG name and bio — uses real name if it's a normal name, detects country from flag emojis for timezone
- **One question at a time**: Never asks two questions in one message
- **Voice notes**: Sent at key moments (pitching, closing, emotional responses, random mid-convo for authenticity)
- **Typing delays**: Simulates reading their message and typing a reply so it feels human
- **Booking link**: Only sent after the user explicitly confirms they want it

---

## QUICK REFERENCE

| What | Where/How |
|------|-----------|
| Client config | `clients/clientname.json` |
| Webhook URL | `https://domain.com/webhook` |
| Reload config | `POST /reload/clientname` |
| Clear conversation | `POST /reset/clientname/subscriberId` |
| Health check | `GET /health` |
| Conversation history | `history/clientname/subscriberId.json` |
| Audio files | `audio/` (auto-cleaned) |
| Flowcharts | `ONBOARDING-DIAGRAM.md` |
