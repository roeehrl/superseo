/**
 * Expo's push service and web push. `port` has the form of the PushPort of the notifier.
 *
 *   const push = createFakePush();
 *   push.sent.at(-1)?.message.body
 *   push.answers('push-1', 'refused')      the device is gone
 *   push.down()                            neither service answers, until push.up()
 *   push.receipt('push-1', 'refused')      Expo took it, and says 15 minutes later that the phone is gone
 */

export interface FakePushDevice {
  readonly id: string;
  readonly kind: 'ios' | 'android' | 'web';
  readonly push_address: string;
  readonly web_push_keys: unknown;
}
export interface FakePushMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly notification_id: string | null;
  readonly event: string | null;
  readonly tag: string;
  readonly urgent: boolean;
  readonly lasts_seconds: number;
  readonly category: 'approval' | null;
}
export interface FakePushSent {
  readonly device: FakePushDevice;
  readonly message: FakePushMessage;
  /** Of a phone alone. */
  readonly ticket: string | null;
}

type Outcome =
  | { readonly state: 'sent'; readonly ticket: string | null }
  | { readonly state: 'refused' }
  | { readonly state: 'later'; readonly why: string }
  | { readonly state: 'failed'; readonly why: string };
type Receipt = 'delivered' | 'refused' | 'failed' | 'unknown';

export function createFakePush() {
  const sent: FakePushSent[] = [];
  const answers = new Map<string, 'refused' | 'later' | 'failed'>();
  const receipts = new Map<string, Receipt>();
  let isDown = false;

  function take(device: FakePushDevice, message: FakePushMessage): Outcome {
    const answer = isDown ? 'later' : answers.get(device.push_address);
    if (answer === 'refused') return { state: 'refused' };
    if (answer !== undefined) return { state: answer, why: 'The fake was told to' };
    const ticket = device.kind === 'web' ? null : `ticket-${sent.length + 1}`;
    sent.push({ device, message, ticket });
    return { state: 'sent', ticket };
  }

  return {
    port: {
      async send(devices: readonly FakePushDevice[], message: FakePushMessage): Promise<readonly Outcome[]> {
        return devices.map((device) => take(device, message));
      },
      async receipts(tickets: readonly string[]): Promise<ReadonlyMap<string, Receipt>> {
        return new Map(
          tickets.map((ticket) => {
            const address = sent.find((one) => one.ticket === ticket)?.device.push_address ?? '';
            return [ticket, receipts.get(address) ?? 'delivered'];
          }),
        );
      },
    },
    /** Every push that a service took, first to last. */
    sent: sent as readonly FakePushSent[],
    /** What the service says of one address from now on. Null: it takes it again. */
    answers(address: string, answer: 'refused' | 'later' | 'failed' | null): void {
      if (answer === null) answers.delete(address);
      else answers.set(address, answer);
    },
    receipt(address: string, receipt: Receipt): void {
      receipts.set(address, receipt);
    },
    down(): void {
      isDown = true;
    },
    up(): void {
      isDown = false;
    },
  };
}
export type FakePush = ReturnType<typeof createFakePush>;
