---
description: Walk through onboarding a new client conversationally and create their config file
---

You are helping the user onboard a new client to AI Setter Pro. Walk them through it conversationally — ask one question at a time, don't dump a huge form on them.

Ask these questions in order, waiting for their answer before moving to the next:

1. **Client name and brand** — "What's the client's first name and brand name?"

2. **Instagram handle** — "What's their Instagram @?"

3. **What they sell** — "What's their main offer? What do they sell and what's included?"

4. **Price** — "Do you want the bot to say the price in DMs or redirect to a call? (most people say 'discussed on call')"

5. **Booking link** — "What's their booking/checkout link?"

6. **Selling vehicle** — "How should the bot close? Options: calendar link (book a free call), direct to checkout (buy now), anti-VSL (send them a video first), pilot program (position as exclusive beta)"

7. **Audience** — "Who's their ideal customer? Describe them in 2-3 sentences."

8. **Personality** — "How does the client talk in DMs? Casual? Professional? Funny? Direct? Ask for 2-3 example DMs they've sent that sound like them."

9. **Qualification questions** — "What 3-5 things does the bot need to know about someone BEFORE pitching them? (e.g., their current situation, what they've tried, their budget, their goals)"

10. **Objections** — "What are the top 3-5 things people say when they push back? And how does the client normally handle each one?"

11. **Social proof** — "Give me 2-3 specific success stories. Names (or fake names), numbers, timelines. Be specific."

12. **Trigger keyword** (optional) — "Do you want the bot to only respond when someone DMs a specific keyword? (e.g., 'ELITE', '444', 'INFO') — leave blank if no."

13. **Voice cloning** (optional) — "Do you have a voice recording from the client? If yes, upload it to ElevenLabs and paste the Voice ID here."

14. **Meta API credentials** — "Do you have the Instagram access token and account ID yet? If not, we'll need to set up the Meta Developer App — should I walk you through that?"

Once you have all the info, create `clients/{clientname}.json` following the structure in `CLAUDE.md`.

After creating the file:
1. Run `git add clients/{clientname}.json`
2. Commit with message: `add {clientname} client config`
3. Push to origin main
4. Confirm Railway deploy or tell them to call `POST /reload/{clientname}`
5. Tell them how to test (DM the IG from their personal account, or use `POST /demo/{clientname}`)

Keep the tone casual and friendly. This is a walkthrough, not an interrogation. If they don't know the answer to something, offer to suggest defaults or skip it.
