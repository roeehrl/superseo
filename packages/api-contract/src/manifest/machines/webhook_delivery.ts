/** One try to deliver one event to one webhook. Chapter 01 section 8, the values in chapter 27 section 17. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const webhookDeliveryStates = [
  {
    key: 'delivered',
    meaning: 'The address answered with a success',
    seen: null,
    end: true,
  },
  {
    key: 'retrying',
    meaning: 'The try failed and another will follow',
    seen: null,
    end: true,
  },
  {
    key: 'failed',
    meaning: 'The twelfth try failed. None follows',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const webhookDeliveryStateSchema = z.enum(webhookDeliveryStates.map((state) => state.key));
export type WebhookDeliveryState = z.infer<typeof webhookDeliveryStateSchema>;

/** `webhook_deliveries.state`. */
export const webhookDeliveryMachine = {
  record: 'Webhook delivery',
  table: 'webhook_deliveries',
  state_column: 'state',
  initial: 'delivered',
  states: webhookDeliveryStates,
  transitions: [
    {
      from: [],
      to: ['delivered'],
      cause: 'The address answered with a success within 10 seconds',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '01 §8',
    },
    {
      from: [],
      to: ['retrying'],
      cause: 'The try failed, and fewer than 12 were made',
      who: ['job'],
      operations: [],
      events: ['webhook.failing'],
      refused_when: [],
      derived: true,
      note: 'The event is written for the first failed try only',
      source: '01 §8',
    },
    {
      from: [],
      to: ['failed'],
      cause: 'The twelfth try over 24 hours failed',
      who: ['job'],
      operations: [],
      events: ['webhook.paused_itself'],
      refused_when: [],
      derived: true,
      source: '01 §8',
    },
  ],
  events: ['webhook.failing', 'webhook.paused_itself'],
  timers: [timer('webhook_delivery_tries'), timer('webhook_answer')],
  note: 'Each try is a row of its own, so a row is written once with its state and never changed.',
  source: '27 §17, 01 §8',
} as const satisfies RecordMachine<WebhookDeliveryState>;
