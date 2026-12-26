/** Push to a phone and to a browser, behind one port. Chapter 05 section 6.7, chapter 25 section 4. */

export type DeviceKind = 'ios' | 'android' | 'web';

export interface PushDevice {
  readonly id: string;
  readonly kind: DeviceKind;
  /** The token of Expo's push service, or the address of the browser's push service. */
  readonly push_address: string;
  /** Of a browser alone: `{ p256dh, auth }`. */
  readonly web_push_keys: unknown;
}

export interface PushMessage {
  readonly title: string;
  /** One line. */
  readonly body: string;
  /** The page of the main app that it opens. */
  readonly url: string;
  /** Null for the test that a person sends to their own devices. */
  readonly notification_id: string | null;
  readonly event: string | null;
  /** A later push with the same tag takes the place of the earlier one on the device. */
  readonly tag: string;
  readonly urgent: boolean;
  /** Seconds after which it is worth nothing any more. */
  readonly lasts_seconds: number;
  /** An approval of one item may be given on the phone, after its own unlock, on the page with the exact text. */
  readonly category: 'approval' | null;
}

export type PushOutcome =
  /** The service took it. `ticket` is what Expo asks for later, to say whether it reached the phone. */
  | { readonly state: 'sent'; readonly ticket: string | null }
  /** The device is gone, or took its permission back. It is removed. */
  | { readonly state: 'refused' }
  /** Worth another try. */
  | { readonly state: 'later'; readonly why: string }
  | { readonly state: 'failed'; readonly why: string };

export type PushReceipt = 'delivered' | 'refused' | 'failed' | 'unknown';

export interface PushPort {
  /** One outcome for each device, in their order. It never throws for one of them. */
  send(devices: readonly PushDevice[], message: PushMessage): Promise<readonly PushOutcome[]>;
  /** What became of tickets, about 15 minutes later. */
  receipts(tickets: readonly string[]): Promise<ReadonlyMap<string, PushReceipt>>;
}

export interface PushServices {
  readonly expo: PushPort;
  readonly web: Pick<PushPort, 'send'>;
}

/** Each device by its own service, both at the same time. */
export function createPush({ expo, web }: PushServices): PushPort {
  return {
    async send(devices, message) {
      const phones = devices.filter(({ kind }) => kind !== 'web');
      const browsers = devices.filter(({ kind }) => kind === 'web');
      const none = Promise.resolve<readonly PushOutcome[]>([]);
      const [toPhones, toBrowsers] = await Promise.all([
        phones.length === 0 ? none : expo.send(phones, message),
        browsers.length === 0 ? none : web.send(browsers, message),
      ]);
      const outcomes = new Map<PushDevice, PushOutcome | undefined>([
        ...phones.map((device, n) => [device, toPhones[n]] as const),
        ...browsers.map((device, n) => [device, toBrowsers[n]] as const),
      ]);
      return devices.map(
        (device) => outcomes.get(device) ?? { state: 'later', why: 'The service did not answer for it' },
      );
    },
    receipts: (tickets) => expo.receipts(tickets),
  };
}
