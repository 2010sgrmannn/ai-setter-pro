import axios from "axios";
import { logger } from "./logger";

const GRAPH_API = "https://graph.instagram.com/v21.0";

// ── Profile lookup cache (keyed by IGSID) ──

export interface IgProfile {
  name?: string;
  username?: string;
  biography?: string;
}

const profileCache = new Map<string, IgProfile | null>();

// Common flag emojis → country names
const FLAG_MAP: Record<string, string> = {
  "\u{1F1FA}\u{1F1F8}": "the US", "\u{1F1EC}\u{1F1E7}": "the UK", "\u{1F1E8}\u{1F1E6}": "Canada",
  "\u{1F1E6}\u{1F1FA}": "Australia", "\u{1F1E9}\u{1F1EA}": "Germany", "\u{1F1EB}\u{1F1F7}": "France",
  "\u{1F1EA}\u{1F1F8}": "Spain", "\u{1F1EE}\u{1F1F9}": "Italy", "\u{1F1E7}\u{1F1F7}": "Brazil",
  "\u{1F1F2}\u{1F1FD}": "Mexico", "\u{1F1EE}\u{1F1F3}": "India", "\u{1F1F5}\u{1F1ED}": "the Philippines",
  "\u{1F1F3}\u{1F1EC}": "Nigeria", "\u{1F1F3}\u{1F1F1}": "the Netherlands", "\u{1F1F5}\u{1F1F1}": "Poland",
  "\u{1F1F7}\u{1F1F4}": "Romania", "\u{1F1F5}\u{1F1F9}": "Portugal", "\u{1F1EE}\u{1F1EA}": "Ireland",
  "\u{1F1F8}\u{1F1EA}": "Sweden", "\u{1F1E6}\u{1F1EA}": "Dubai", "\u{1F1F3}\u{1F1FF}": "New Zealand",
  "\u{1F1FF}\u{1F1E6}": "South Africa", "\u{1F1F8}\u{1F1EC}": "Singapore", "\u{1F1EF}\u{1F1F5}": "Japan",
  "\u{1F1E8}\u{1F1F4}": "Colombia", "\u{1F1E6}\u{1F1F7}": "Argentina", "\u{1F1E8}\u{1F1F1}": "Chile",
};

function detectCountry(bio: string): string | undefined {
  // Check for flag emojis
  for (const [flag, country] of Object.entries(FLAG_MAP)) {
    if (bio.includes(flag)) return country;
  }
  // Check for common location patterns in bio
  const locMatch = bio.match(/(?:based in|from|located in|living in|📍)\s*([A-Za-z\s]+)/i);
  if (locMatch) return locMatch[1].trim();
  return undefined;
}

// Simple check: is this a real first name or a gamertag?
function extractRealName(name?: string): string | undefined {
  if (!name) return undefined;
  const first = name.split(/\s+/)[0];
  // Skip if it looks like a username: has numbers, underscores, is all caps, too long, or all lowercase with no vowels
  if (/[\d_.]/.test(first)) return undefined;
  if (first.length > 15 || first.length < 2) return undefined;
  if (first === first.toUpperCase() && first.length > 3) return undefined;
  // Must have at least one vowel (filters out "xkcd" type names)
  if (!/[aeiouAEIOU]/.test(first)) return undefined;
  return first;
}

export async function fetchIgProfile(
  userId: string,
  accessToken: string
): Promise<IgProfile | null> {
  if (profileCache.has(userId)) return profileCache.get(userId) || null;

  try {
    const { data } = await axios.get(`${GRAPH_API}/${userId}`, {
      params: {
        fields: "name,profile_pic",
        access_token: accessToken,
      },
      timeout: 8000,
    });

    const profile: IgProfile = {
      name: data.name || undefined,
      username: data.username || undefined,
      biography: data.biography || undefined,
    };

    profileCache.set(userId, profile);
    logger.info("IG profile fetched", { userId, username: profile.username });
    return profile;
  } catch (error: any) {
    logger.warn("IG profile lookup failed", { userId, status: error.response?.status, error: error.message });
    profileCache.set(userId, null);
    return null;
  }
}

export { detectCountry, extractRealName };

// ── Send text message ──

export async function sendInstagramText(
  accountId: string,
  accessToken: string,
  recipientId: string,
  text: string
): Promise<void> {
  try {
    await axios.post(
      `${GRAPH_API}/${accountId}/messages`,
      {
        recipient: { id: recipientId },
        message: { text },
      },
      {
        params: { access_token: accessToken },
        timeout: 15000,
      }
    );
  } catch (error: any) {
    logger.error("Instagram text send failed", {
      status: error.response?.status,
      data: error.response?.data,
    });
    throw error;
  }
}

// ── Private reply to a comment (comment → DM automation) ──

export async function sendPrivateReply(
  accountId: string,
  accessToken: string,
  commentId: string,
  text: string
): Promise<void> {
  try {
    await axios.post(
      `${GRAPH_API}/${accountId}/messages`,
      {
        recipient: { comment_id: commentId },
        message: { text },
      },
      {
        params: { access_token: accessToken },
        timeout: 15000,
      }
    );
  } catch (error: any) {
    logger.error("Instagram private reply failed", {
      status: error.response?.status,
      data: error.response?.data,
    });
    throw error;
  }
}

// ── Send audio/voice note ──

export async function sendInstagramAudio(
  accountId: string,
  accessToken: string,
  recipientId: string,
  audioUrl: string
): Promise<void> {
  logger.info("Sending audio via Instagram Graph API", { recipientId, audioUrl });

  try {
    await axios.post(
      `${GRAPH_API}/${accountId}/messages`,
      {
        recipient: { id: recipientId },
        message: {
          attachment: {
            type: "audio",
            payload: { url: audioUrl },
          },
        },
      },
      {
        params: { access_token: accessToken },
        timeout: 15000,
      }
    );
    logger.info("Instagram audio sent", { recipientId });
  } catch (error: any) {
    logger.error("Instagram audio failed", {
      status: error.response?.status,
      data: error.response?.data,
    });
    throw error;
  }
}

// ── Send typing indicator (makes it feel real) ──

export async function sendTypingOn(
  accountId: string,
  accessToken: string,
  recipientId: string
): Promise<void> {
  try {
    await axios.post(
      `${GRAPH_API}/${accountId}/messages`,
      {
        recipient: { id: recipientId },
        sender_action: "typing_on",
      },
      {
        params: { access_token: accessToken },
        timeout: 5000,
      }
    );
  } catch {
    // typing indicator is optional, don't fail on it
  }
}

// ── Send image (for booking link cards, etc.) ──

export async function sendInstagramImage(
  accountId: string,
  accessToken: string,
  recipientId: string,
  imageUrl: string
): Promise<void> {
  try {
    await axios.post(
      `${GRAPH_API}/${accountId}/messages`,
      {
        recipient: { id: recipientId },
        message: {
          attachment: {
            type: "image",
            payload: { url: imageUrl },
          },
        },
      },
      {
        params: { access_token: accessToken },
        timeout: 15000,
      }
    );
  } catch (error: any) {
    logger.error("Instagram image send failed", {
      status: error.response?.status,
      data: error.response?.data,
    });
    throw error;
  }
}

// ── Helper: sleep for natural delays between messages ──

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
