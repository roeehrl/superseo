/** An outside address that an organization's events are sent to. Chapter 01 section 8. */

export interface PostedDelivery {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** The same interface as `createWebhookSender` of the event hub. It keeps what it got, the first one first. */
export function createFakeWebhookAddress() {
  const posted: PostedDelivery[] = [];
  let code: number | null = 204;
  let meanwhile: (() => Promise<void>) | null = null;
  return {
    posted: posted as readonly PostedDelivery[],
    /** What it answers from now on. Null: nothing within 10 seconds. */
    answers(next: number | null): void {
      code = next;
    },
    /** Something that happens once, while it takes its time to answer. */
    whileAnswering(work: () => Promise<void>): void {
      meanwhile = work;
    },
    async post(delivery: PostedDelivery): Promise<{ code: number | null }> {
      posted.push(delivery);
      const work = meanwhile;
      meanwhile = null;
      await work?.();
      return { code };
    },
  };
}
export type FakeWebhookAddress = ReturnType<typeof createFakeWebhookAddress>;
