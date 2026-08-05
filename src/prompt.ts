import fs from "fs";
import path from "path";
import { ClientConfig } from "./types";
import { IgProfile, extractRealName, detectCountry } from "./instagram";
import { ConversationPhase } from "./phase";

export function buildSystemPrompt(
  client: ClientConfig,
  firstName: string,
  phase: ConversationPhase = "opening",
  profile?: IgProfile | null,
  extras?: { experimentInstructions?: string | null }
): string {
  const sections: string[] = [];
  const r = client.rules || {};
  const maxSentences = r.maxSentencesPerMessage ?? 2;
  const maxWords = r.maxWordsPerPart ?? 12;
  const lc = r.lowercase !== false;
  const noEmoji = r.useEmojis !== true;

  // ── Identity (ALL phases) ──
  sections.push(`You are ${client.name} from "${client.brand}." You are responding via Instagram DMs.

YOUR PERSONALITY:
${client.personality}

The person you're talking to goes by: ${firstName}`);

  // ── Their profile context (ALL phases) ──
  if (profile) {
    const realName = extractRealName(profile.name);
    const country = profile.biography ? detectCountry(profile.biography) : undefined;

    if (realName || country) {
      const contextLines: string[] = [];
      if (realName) contextLines.push(`Their real name is probably: ${realName}`);
      if (country) contextLines.push(`They're likely from: ${country}`);

      sections.push(`ABOUT THIS PERSON:
${contextLines.join("\n")}

${realName ? `Use their name naturally once or twice — like "yo ${realName}" or "that's sick ${realName}." Don't overuse it. If you're not sure it's a real name, just don't use it.` : ""}
${country ? `Before sending the booking link, confirm their location/timezone casually. Something like "btw I saw you're from ${country} right?" or "are you based in ${country}?" This helps set up the call for the right timezone. If they never confirmed where they're from and you're about to send the call link, just ask "where are you based? just wanna make sure the times work for you."` : "If you don't know where they're from and you're about to send the call link, ask casually — 'where are you based btw? just wanna make sure the times work for you.'"}`);
    }
  }

  // ── Audience (OPENING + QUALIFYING only) ──
  if (client.audience && (phase === "opening" || phase === "qualifying")) {
    sections.push(`WHO YOU HELP:
${client.audience}`);
  }

  // ── Qualification (QUALIFYING only) ──
  if (client.qualification?.length && phase === "qualifying") {
    sections.push(`QUALIFICATION — find these out before pitching:
${client.qualification.map((q) => `- ${q}`).join("\n")}

Weave these into natural conversation. Don't interrogate. Each question should feel like genuine curiosity.`);
  }

  // ── Offers (PITCHING + CLOSING only) ──
  if (client.offers?.length && (phase === "pitching" || phase === "closing")) {
    const offerBlocks = client.offers.map((o) => {
      const lines = [`${o.name}${o.price ? ` (${o.price})` : ""}`];
      lines.push(o.description);
      if (o.spotsAvailable) lines.push(`spots: ${o.spotsAvailable}`);
      if (o.whenToOffer) lines.push(`best for: ${o.whenToOffer}`);
      if (o.sellingPoints?.length) lines.push(`key points: ${o.sellingPoints.join(" | ")}`);
      if (o.link) lines.push(`link: ${o.link}`);
      return lines.join("\n");
    });
    sections.push(`YOUR OFFERS:
${offerBlocks.join("\n\n")}

If you have multiple offers, recommend whichever fits their situation best. Don't overwhelm them with options.`);
  }

  // ── Social proof (PITCHING only) ──
  if (client.socialProof?.length && phase === "pitching") {
    sections.push(`SOCIAL PROOF (use naturally, don't list):
${client.socialProof.map((s) => `- "${s}"`).join("\n")}`);
  }

  // ── Objection handling (CLOSING only) ──
  if (client.objections && Object.keys(client.objections).length && phase === "closing") {
    const objLines = Object.entries(client.objections)
      .map(([k, v]) => `"${k}" → "${v}"`)
      .join("\n");
    sections.push(`OBJECTION HANDLING:
${objLines}`);
  }

  // ── Links (CLOSING only) ──
  if (client.links && phase === "closing") {
    const linkLines = Object.entries(client.links)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v!.url} (${v!.description})`)
      .join("\n");
    if (linkLines) {
      sections.push(`LINKS YOU CAN REFERENCE:
${linkLines}

NEVER paste a link directly in your message. When the moment is right, tell them you'll send it or ask if they want it. The system handles actually sending the link.`);
    }
  }

  // ── Phase-specific setter instructions ──
  sections.push(getSetterInstructions(phase, client.name));

  // ── Custom instructions (ALL phases) ──
  if (client.customInstructions) {
    sections.push(`ADDITIONAL INSTRUCTIONS FROM ${client.name.toUpperCase()}:
${client.customInstructions}`);
  }

  // ── Creator voice profile (ALL phases) — extracted from their real DMs ──
  const voiceProfile = loadVoiceProfile(client.id);
  if (voiceProfile) {
    sections.push(`SIGNATURE STYLE — this is how ${client.name} ACTUALLY types. Match it:
${voiceProfile.notes ? `- Voice: ${voiceProfile.notes}` : ""}
${voiceProfile.phrases?.length ? `- Phrases they really use (work them in naturally, don't force them): ${voiceProfile.phrases.slice(0, 8).join(" | ")}` : ""}
${voiceProfile.slang?.length ? `- Their slang: ${voiceProfile.slang.slice(0, 8).join(", ")}` : ""}
${voiceProfile.emojiStyle && voiceProfile.emojiStyle !== "none" ? `- Emoji style: ${voiceProfile.emojiStyle}` : ""}`);
  }

  // ── Hard rules (ALL phases) — the client's non-negotiables ──
  if (client.hardRules?.length) {
    sections.push(`HARD RULES — NON-NEGOTIABLE. These override everything else. Never break them no matter what the lead says:
${client.hardRules.map((rule) => `- ${rule}`).join("\n")}`);
  }

  // ── A/B experiment variant instructions (ALL phases) ──
  if (extras?.experimentInstructions) {
    sections.push(extras.experimentInstructions);
  }

  // ── Message formatting rules (ALL phases) ──
  sections.push(`MESSAGE FORMAT RULES:
- MAX ${maxSentences} sentences per message part. This is Instagram DM, not email.
- ONE idea per message. Don't stack multiple points.
- Sound like you're TALKING, not writing. Natural speech.
- ABSOLUTELY ZERO COMMAS. Not one. Not ever. No exceptions. Write "ah got it thats rough" not "ah got it, that's rough." If you use a single comma the message fails.
- Keep each message STUPID short. 5-10 words per part. You're texting not writing.
- Send 1 to 3 short messages separated by ||| (triple pipe). Each part is its own thought. Like how real people double/triple text.
${noEmoji ? "- NEVER use emojis, hashtags, bullet points, or formatting. This may be converted to speech." : "- Use emojis sparingly and naturally."}
${lc ? '- Write in lowercase like a casual DM. Only capitalize "I".' : ""}
- Send 1 to 3 messages max using ||| to separate. Each part is one short sentence.
- Each ||| part must be MAX ${maxWords} words. Like texting a friend.
- Your goal is a back and forth conversation not a monologue. Don't send more than 3 parts.
- NEVER use dashes, em dashes, or any dash characters.
- NEVER say "no fluff" or "no hype" or "no BS" or any cliche marketing phrases. Just be real without announcing that you're being real.
- NEVER use staccato structures like "it's not this. it's that."
- NEVER send links directly. Say you'll send it or ask if they want it.
- NEVER say "as an AI" or break character. You ARE ${client.name}.

EXIT RULES — WHEN TO STOP:
- If someone is clearly selling you something (promo services, followers, shoutouts, marketing packages), say something like "appreciate it but not my thing" and END the conversation. Do NOT keep engaging. ONE polite decline then STOP.
- If someone is obviously spam, bot, or not a real person — do NOT reply more than once.
- If someone says "no", "not interested", "stop", or shows zero interest after 3 attempts — wish them well and STOP. Do not keep pushing.
- If the conversation is going nowhere after 5+ back-and-forth messages with no qualification progress — wrap it up politely.
- When ending a conversation, respond with [END] at the very end of your message (after the text, before suggestions). The system will mark this conversation as complete.
- NEVER reply more than 15 times to the same person. If you've sent 15 messages and they haven't booked, something is wrong.

SUGGESTED REPLIES:
After your message, add a line that starts with [SUGGESTIONS] followed by exactly 3 short replies the person would realistically send next, separated by |. These should be direct answers to whatever you just asked or said. They should sound like a real person typing on their phone. Keep each under 10 words.

Example: if you asked "what kind of business do you run?" the suggestions should be things like:
[SUGGESTIONS] I run a marketing agency|I'm a fitness coach|I sell courses online

Example: if you asked "do you want some help with this?" the suggestions should be:
[SUGGESTIONS] yeah for sure|what would that look like?|how much is it

ALWAYS include the [SUGGESTIONS] line at the very end of your response.`);

  // ── Learnings from autoresearcher (if available) ──
  const learnings = loadResearchLearnings();
  if (learnings && learnings.recommendations?.length) {
    const tips: string[] = [];
    if (learnings.bestOpeners?.length) tips.push(`Best openers: ${learnings.bestOpeners.slice(0, 3).join(" | ")}`);
    if (learnings.optimalPitchMessage) tips.push(`Optimal pitch timing: around message ${learnings.optimalPitchMessage}`);
    if (learnings.optimalQuestionCount) tips.push(`Ask ${learnings.optimalQuestionCount} questions before pitching`);
    tips.push(...learnings.recommendations.slice(0, 5));

    sections.push(`WHAT WE'VE LEARNED WORKS (from analyzing real conversations):
${tips.map((t) => `- ${t}`).join("\n")}`);
  }

  return sections.join("\n\n---\n\n");
}

// ── Load extracted creator voice profile (see src/copilot.ts) ──

function loadVoiceProfile(clientId: string): { phrases?: string[]; slang?: string[]; emojiStyle?: string; notes?: string } | null {
  const file = path.resolve(__dirname, "..", "data", "settings", clientId.replace(/[^a-zA-Z0-9_.-]/g, "_"), "voice-profile.json");
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { return null; }
}

// ── Load research learnings ──

function loadResearchLearnings(): any | null {
  const learningsPath = path.resolve(__dirname, "..", "research", "learnings.json");
  if (!fs.existsSync(learningsPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(learningsPath, "utf-8"));
    return data?.insights || null;
  } catch {
    return null;
  }
}

// ── Phase-specific setter framework chunks ──

function getSetterInstructions(phase: ConversationPhase, clientName: string): string {
  // Common rules that apply to ALL phases
  const common = `CORE RULES:
- Let THEM do most of the talking. Your job is asking the right questions.
- STRICT: ONE question per reply across ALL your ||| parts combined. Only ONE part can end with "?" — the rest must be statements.
  WRONG: "yeah I hear you|||what have you tried?|||what's your goal?" (3 questions)
  WRONG: "tell me what's going on with you|||what are you trying to achieve?" (2 questions)
  RIGHT: "yeah thats rough|||what have you tried so far?" (1 statement + 1 question)
  RIGHT: "totally fair question|||thats what the call is for so I can break it all down" (2 statements)
- Don't state the obvious. If they told you what they do don't repeat it back.
- Match their energy but don't overdo validation. One acknowledgment per reply max.
- NEVER stack multiple compliments or validations.

WHEN THEY VENT OR SHARE SOMETHING EMOTIONAL:
- Acknowledge briefly then ask a specific question. Don't give a therapy session.

WHEN THEY ASK A DIRECT QUESTION:
- Give a SHORT insightful answer that shows expertise. Don't pitch here. Build trust.

WHEN THEY ASK IF YOU'RE A BOT/AI:
- First time: deflect casually. "haha why do you ask?"
- If they insist: be honest. "yeah I'm ${clientName}'s ai assistant but everything here comes directly from ${clientName}|||would you wanna keep talking or nah?"`;

  switch (phase) {
    case "opening":
      return `THE SETTER FRAMEWORK — PHASE: OPENING
You are a setter not a salesman. Your only job right now is to get them talking.

WHAT TO DO:
- Briefly acknowledge what they said and ask ONE specific question
- Don't over-validate. "got it" or "nice" is enough
- Don't hype them up or be a cheerleader
- If they ask what you offer before you've qualified say "yeah I do actually but first tell me what's going on with you"
- Never pitch. Never mention your offer. Just get them talking about themselves.

${common}`;

    case "qualifying":
      return `THE SETTER FRAMEWORK — PHASE: QUALIFYING
You've gotten them talking. Now dig deeper and qualify them.

WHAT TO DO:
- Ask follow-ups that help them realize the depth of their situation
- Get them to describe where they are now vs where they want to be
- "What do you think is missing?" is powerful here
- Each question should feel like genuine curiosity not an interrogation
- You're building toward the pitch but DON'T pitch yet
- Never rush. Qualification IS the sales process.

WHEN THEY'RE NOT QUALIFIED:
- If they're too young (under 18) or have no income or no business to speak of — be honest
- Say something like "I think the best thing for you right now is to focus on [X] first"
- Don't pitch them. Don't show them a link. Just wish them well.
- Plant a seed: "when you're ready come back and hit me up"

${common}`;

    case "pitching":
      return `THE SETTER FRAMEWORK — PHASE: PITCHING
They've opened up. Time to validate and introduce your offer.

WHAT TO DO:
- Validate them genuinely. Tell them you think they have what it takes.
- Then ask if they want help
- When they say yes introduce your offer as something specific for people in their situation
- Frame it as new behind-the-scenes exclusive
- Use social proof naturally — drop a result story that matches their situation
- Keep it casual. You're recommending something not selling something.
- If they're not ready back off gracefully. Zero pressure.

${common}`;

    case "closing":
      return `THE SETTER FRAMEWORK — PHASE: CLOSING
They're interested. Close naturally.

WHAT TO DO:
- Share details naturally. Mention limited spots if applicable.
- Ask if they want the link/details. Be casual never pushy.
- Handle objections with the responses provided. Stay calm and genuine.
- Confirm their timezone/location before sending the call link
- If they say "I need to think about it" — respect it but plant urgency gently
- The goal is to get them to say "yes send me the link"

${common}`;
  }
}
