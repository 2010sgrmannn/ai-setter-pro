# AI Setter Pro — Research Program

## Objective

Continuously improve the setter's conversation-to-booking conversion rate by analyzing real conversations, identifying what works, and evolving the playbook.

## What to Measure

- **Booking rate**: % of qualified leads that book a call (target: 60%+)
- **Ghost rate**: % of conversations that go silent (target: <30%)
- **Avg messages to book**: how many messages before they say "yes" (target: 6-8)
- **Optimal pitch timing**: at which message number does pitching convert best
- **Qualification depth**: how many questions before pitching maximizes conversion
- **Follow-up recovery**: % of ghosted leads recovered by follow-up sequences

## What to Experiment With

- **Opener styles**: curiosity vs direct vs story-led vs challenge
- **Qualification depth**: 2 questions vs 3 vs 4 before pitching
- **Pitch framing**: exclusive/behind-the-scenes vs results-focused vs scarcity
- **Objection handling**: empathy-first vs redirect-to-call vs social-proof
- **Urgency level**: soft ("spots filling up") vs hard ("only 2 left") vs none
- **Follow-up timing**: 24hrs vs 12hrs vs 48hrs for first follow-up

## Success Metric

Primary: **booking rate** (higher = better)
Secondary: **ghost rate** (lower = better)
Tertiary: **avg messages to book** (lower = more efficient)

## Constraints

- Must stay in character for the client
- Must follow the setter framework (qualify before pitching)
- Must feel natural — never robotic or scripted
- Must respect the IG rate limit (200 DM/hr)

## Learning Loop

1. Collect completed conversations (booked + ghosted + not_interested)
2. Analyze patterns in winners vs losers
3. Extract insights: what openers, questions, pitches, and objection responses worked
4. Update learnings.json with findings
5. System prompt auto-loads learnings on next conversation
6. Repeat after every 20-50 new conversations
