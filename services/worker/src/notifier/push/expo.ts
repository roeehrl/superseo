/** Expo's push service, for the iOS and Android builds. https://docs.expo.dev/push-notifications/sending-notifications/ */
import { z } from 'zod';
import type { PushOutcome, PushPort, PushReceipt } from './port.ts';

const sendAddress = 'https://exp.host/--/api/v2/push/send';
const receiptAddress = 'https://exp.host/--/api/v2/push/getReceipts';
/** The most messages of one request, and the most receipts. */
const mostMessages = 100;
const mostReceipts = 1000;

const detail = z.object({ error: z.string().optional() }).optional().catch(undefined);
const ticketSchema = z.union([
  z.object({ status: z.literal('ok'), id: z.string().min(1) }),
  z.object({ status: z.literal('error'), details: detail }),
]);
const sentSchema = z.object({ data: z.array(ticketSchema) });
const receiptsSchema = z.object({
  data: z.record(z.string(), z.object({ status: z.enum(['ok', 'error']), details: detail })),
});

const chunks = <Item>(items: readonly Item[], size: number): Item[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, n) => items.slice(n * size, (n + 1) * size));

export interface ExpoOptions {
  /** The access token of PUSH_TOKEN_FILE. With push security on, nobody else can send to our phones. */
  readonly token: string;
  readonly fetch: typeof fetch;
}

export function createExpoPush({ token, fetch }: ExpoOptions): PushPort {
  const post = (address: string, body: unknown): Promise<Response> =>
    fetch(address, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  return {
    async send(devices, message) {
      const outcomes: PushOutcome[] = [];
      for (const part of chunks(devices, mostMessages)) {
        const all = (outcome: PushOutcome) => outcomes.push(...part.map(() => outcome));
        try {
          const response = await post(
            sendAddress,
            part.map((device) => ({
              to: device.push_address,
              title: message.title,
              body: message.body,
              data: { url: message.url, notification_id: message.notification_id, event: message.event },
              sound: 'default',
              ttl: message.lasts_seconds,
              priority: message.urgent ? 'high' : 'default',
              interruptionLevel: message.urgent ? 'time-sensitive' : 'active',
              channelId: message.urgent ? 'stop' : 'needs_you',
              collapseId: message.tag,
              tag: message.tag,
              ...(message.category === null ? {} : { categoryId: message.category }),
            })),
          );
          if (!response.ok) {
            await response.body?.cancel();
            const why = `Expo's push service answered ${response.status}`;
            all({ state: response.status === 429 || response.status >= 500 ? 'later' : 'failed', why });
            continue;
          }
          const { data } = sentSchema.parse(await response.json());
          for (const n of part.keys()) outcomes.push(outcomeOf(data[n]));
        } catch {
          all({ state: 'later', why: "Expo's push service did not answer" });
        }
      }
      return outcomes;
    },

    async receipts(tickets) {
      const found = new Map<string, PushReceipt>(tickets.map((ticket) => [ticket, 'unknown']));
      for (const ids of chunks(tickets, mostReceipts)) {
        const response = await post(receiptAddress, { ids });
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(`Expo's push service answered ${response.status} for its receipts`);
        }
        const { data } = receiptsSchema.parse(await response.json());
        for (const [id, receipt] of Object.entries(data)) {
          const refused = receipt.details?.error === 'DeviceNotRegistered';
          found.set(id, receipt.status === 'ok' ? 'delivered' : refused ? 'refused' : 'failed');
        }
      }
      return found;
    },
  };
}

function outcomeOf(ticket: z.output<typeof ticketSchema> | undefined): PushOutcome {
  if (ticket === undefined) return { state: 'later', why: 'Expo gave no ticket for it' };
  if (ticket.status === 'ok') return { state: 'sent', ticket: ticket.id };
  const error = ticket.details?.error;
  if (error === 'DeviceNotRegistered') return { state: 'refused' };
  if (error === 'MessageRateExceeded') return { state: 'later', why: 'Too many messages to this phone' };
  return { state: 'failed', why: error ?? 'Expo refused it' };
}
