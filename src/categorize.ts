import { MessageCategory } from "./types";

// Universal message categorization — works for any niche

export function categorizeMessage(
  message: string,
  history: Array<{ role: string; content: string }>
): MessageCategory {
  const msg = message.toLowerCase().trim();

  // ALWAYS send to AI — identity questions, objections, follow-ups
  const alwaysAI = /\b(bot|ai|real person|automated|robot|human|fake|are you)\b/i;
  if (alwaysAI.test(msg)) return "hot";

  // HOT — automation triggers
  const automationTriggers = /^(999|888|777|start|go|ready|info|yes)$/i;
  if (automationTriggers.test(msg.trim())) return "hot";

  // HOT — buying signals
  const hotPatterns =
    /\b(coach|help me|help with|session|1.on.1|advice|situation|book|how much|price|cost|sign me up|i need|please help|work with you|struggling|what do i do|what should i do|what can i do|lost|confused|hurting|heartbroken|heart broken|leaving me|left me|broke up|break up|breaking up|dumped|moved on|moving on|stay with|won'?t stay|let me go|gave up|give up|giving up|abandon|begging|pleading|desperate|i'?ll do anything|do anything for|save (my|this|our)|fight for|fighting for|get (him|her|them) back|win (him|her|them) back|second chance|another chance|take me back|come back|don'?t leave|please don'?t|can'?t lose|losing (him|her)|miss (him|her)|want (him|her) back|we were together|is leaving|blocked me|ignoring me|avoiding me|doesn'?t want me|doesn'?t love me|stopped loving|love of my life|soulmate|can'?t live without|toxic|narcissist|manipulat|gasligh|emotional abuse|controlling|possessive|jealous|insecure|attachment|avoidant|anxious attach|codependent|mixed signals|hot and cold|breadcrumb|string(ing|s) me along|playing games|using me|taking me for granted|doesn'?t appreciate|i deserve better|not good enough|what'?s wrong with me|why doesn'?t he|why doesn'?t she|why do men|why do guys|ego|conditions|ultimatum|test me|testing me|prove myself|can'?t (afford|pay)|payment plan|discount|deal|invest in myself|ready to (change|start|commit|invest|grow)|transformation|breakthrough|stuck in|pattern|cycle|keep (attracting|repeating|doing)|self.sabotag|hold(ing)? me back|what'?s stopping|fear of|afraid to|scared to|anxiety|depression|overwhelm|burnout|exhausted|drained|at (my|a) (breaking point|limit|lowest)|rock bottom|dark place|need (guidance|direction|clarity|support|someone|a plan))\b/i;
  if (hotPatterns.test(msg)) return "hot";

  // HOT — venting / emotional
  const ventingPatterns =
    /\b(i don'?t know what to do|i'?m so (tired|done|sick|hurt|confused|frustrated|sad|scared|lost|broken|exhausted|drained|overwhelmed|stressed|anxious|depressed|lonely|hopeless|helpless|miserable|devastated)|cry(ing|ed|s)?|cries|tears|can'?t stop (thinking|crying|feeling)|broke my heart|cheated|cheat(s|ing) on|ghosted|ghost(s|ing) me|won'?t (text|call|commit|respond|reply|answer|talk|listen|change|try)|keeps (pulling|pushing|running|lying|hurting|ignoring|avoiding|leaving) (away|me|out)|i feel (so |)(alone|broken|stuck|empty|worthless|invisible|unloved|unwanted|abandoned|rejected|used|numb|nothing)|can'?t (eat|sleep|focus|function|breathe|think|stop)|up all night|no one understands|nobody cares|i have no one|all alone|fell apart|falling apart|i'?m (dying|breaking|falling|losing|drowning|suffocating)|pain|agony|suffering|misery|trauma|trigger(ed|s|ing)|panic|suicidal|self.harm|worst (time|moment|period)|unbearable|can'?t take|can'?t handle|can'?t deal|too much|at my limit|end of my rope|scared to lose|terrified|freaking out|panicking|obsessing|overthinking|can'?t get over|can'?t move on|still (love|miss|think about|want) (him|her)|killing me|destroying me|tearing me apart)\b/i;
  if (ventingPatterns.test(msg)) return "hot";

  // HOT — long messages are never casual
  if (msg.length > 150) return "hot";

  // POTENTIAL — questions, context, relationship details
  const potentialPatterns =
    /\b(question|actually|btw|wondering|curious|tell me|how do|why do|can i ask|what (do you|should i)|any tips|what if|is it normal|does he|does she|should i|would you|do you think|in your (opinion|experience)|i'?ve been (thinking|wondering|dealing|going through)|my (boyfriend|girlfriend|husband|wife|partner|ex|guy|man|relationship|marriage|business|career|health|weight|life)|this guy|this man|this girl|he (said|told|did|texted|called|asked|wants)|she (said|told|did|texted|called|asked|wants)|we (had|have|been|just|recently|started|stopped)|dating|talking to|seeing someone|long distance|red flag|green flag|something (feels|felt) (off|wrong|different)|changed|not the same|used to be|at first|in the beginning|how (does|do) (your|the) (program|offer|call|session|coaching))\b/i;
  if (potentialPatterns.test(msg)) return "potential";

  // POTENTIAL — medium-length messages
  if (msg.length > 60) return "potential";

  // POTENTIAL — returning subscribers
  if (history.length >= 2) return "potential";

  // CASUAL — story replies, generic compliments, one-word reactions
  return "casual";
}

// Quick casual replies
const casualReplies = [
  "haha appreciate that",
  "thank you!",
  "means a lot",
  "love that, thank you!",
  "appreciate you",
  "glad it resonated!",
  "thank you so much",
];

const probeMessages = [
  "heyyy btw you just here for the content or looking for help with something specific?",
  "appreciate that! btw are you just vibing with the content or is there something going on you'd want advice on?",
  "thank you! hey random question, are you dealing with something right now or just here for the posts?",
  "love that you're here! btw is there something specific you're going through or you just enjoying the content?",
];

export function getRandomCasualReply(): string {
  return casualReplies[Math.floor(Math.random() * casualReplies.length)];
}

export function getRandomProbe(): string {
  return probeMessages[Math.floor(Math.random() * probeMessages.length)];
}
