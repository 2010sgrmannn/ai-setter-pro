import axios from "axios";
import { logger } from "./logger";

const GRAPH_API = "https://graph.instagram.com/v21.0";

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
