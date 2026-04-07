import { logger } from "./logger";

export interface RateLimitStatus {
  messagesSentThisHour: number;
  remaining: number;
  level: "green" | "yellow" | "red" | "critical";
}

const IG_HOURLY_LIMIT = 200;

export class RateLimiter {
  private counters = new Map<string, number[]>();

  // Record a sent message
  recordSent(clientId: string): void {
    const timestamps = this.counters.get(clientId) || [];
    timestamps.push(Date.now());
    this.counters.set(clientId, timestamps);
  }

  // Get current rate limit status for a client
  getStatus(clientId: string): RateLimitStatus {
    this.prune(clientId);
    const timestamps = this.counters.get(clientId) || [];
    const sent = timestamps.length;
    const remaining = Math.max(0, IG_HOURLY_LIMIT - sent);

    let level: RateLimitStatus["level"];
    if (sent < 120) level = "green";
    else if (sent < 150) level = "yellow";
    else if (sent < 180) level = "red";
    else level = "critical";

    if (level !== "green") {
      logger.warn("Rate limit warning", { clientId, level, sent, remaining });
    }

    return { messagesSentThisHour: sent, remaining, level };
  }

  // Get delay multiplier based on rate limit pressure
  getDelayMultiplier(clientId: string): number {
    const { level } = this.getStatus(clientId);
    switch (level) {
      case "green": return 1;
      case "yellow": return 1.5;
      case "red": return 2;
      case "critical": return 3;
    }
  }

  // Remove timestamps older than 1 hour
  private prune(clientId: string): void {
    const timestamps = this.counters.get(clientId);
    if (!timestamps) return;

    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    const pruned = timestamps.filter((t) => t > oneHourAgo);
    this.counters.set(clientId, pruned);
  }
}
