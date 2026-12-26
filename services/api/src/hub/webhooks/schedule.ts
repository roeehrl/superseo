/**
 * When a failed delivery is tried again. Chapter 01 section 8: 12 tries over 24 hours, with growing gaps.
 * The gaps are ours: each is about twice the one before, and the eleven together are 24 hours.
 */
const gapMinutes = [1, 2, 4, 8, 15, 30, 60, 120, 240, 360, 600] as const;

export const triesMost = gapMinutes.length + 1;

/**
 * The key of the job of an event's next try. Everybody who queues a try uses it, the sweep too, so that there
 * is one job for it.
 */
export const deliveryKey = (webhookId: string, number: number): string => `webhook:${webhookId}:${number}`;

/** An address that does not answer within 10 seconds has failed. */
export const answersWithinMs = 10_000;

/** When the next try is due after the try with this number failed. Null after the last. */
export function nextTryAt(tried: number, now: Date): Date | null {
  const gap = gapMinutes[tried - 1];
  return gap === undefined ? null : new Date(now.getTime() + gap * 60_000);
}
