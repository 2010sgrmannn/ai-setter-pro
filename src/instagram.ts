import axios from "axios";
import { logger } from "./logger";

export async function sendInstagramAudio(
  accountId: string,
  accessToken: string,
  recipientIgsid: string,
  audioUrl: string
): Promise<void> {
  logger.info("Sending audio via Instagram Graph API", { recipientIgsid, audioUrl });

  try {
    const res = await axios.post(
      `https://graph.instagram.com/v21.0/${accountId}/messages`,
      {
        recipient: { id: recipientIgsid },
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
    logger.info("Instagram audio sent", { messageId: res.data.message_id });
  } catch (error: any) {
    logger.error("Instagram audio failed", {
      status: error.response?.status,
      data: error.response?.data,
    });
    throw new Error(`Instagram audio failed: ${error.message}`);
  }
}
