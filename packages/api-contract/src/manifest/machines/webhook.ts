/** Webhook. Chapter 21 sections 25 and 25.1, owned by chapter 01 section 8. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const webhookStates = [
  {
    key: 'active',
    meaning: 'Events are sent to it',
    seen: '`Data`',
  },
  {
    key: 'failing',
    meaning: 'A try of a delivery failed. Events are still sent, and the failed one is tried again',
    seen: '`Data`: "failing"',
  },
  {
    key: 'paused',
    meaning: 'One delivery failed 12 times over 24 hours. Nothing more is sent to it',
    seen: '`Data`: paused, with the last answer the address gave, and Resume',
  },
] as const satisfies readonly MachineState[];

export const webhookStateSchema = z.enum(webhookStates.map((state) => state.key));
export type WebhookState = z.infer<typeof webhookStateSchema>;

/** `webhooks.state`. */
export const webhookMachine = {
  record: 'Webhook',
  table: 'webhooks',
  state_column: 'state',
  initial: 'active',
  states: webhookStates,
  transitions: [
    {
      from: [],
      to: ['active'],
      cause: 'An admin saves an address and the events it wants',
      who: ['admin'],
      operations: ['event.webhook_save'],
      events: [],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '01 §8, 20',
    },
    {
      from: ['active'],
      to: ['failing'],
      cause:
        'A try of a delivery failed for the first time: no answer within 10 seconds, or anything but a success',
      who: ['job'],
      operations: [],
      events: ['webhook.failing'],
      refused_when: [],
      derived: true,
      source: '21 §25 row 18 and §25.1',
    },
    {
      from: ['failing'],
      to: ['paused'],
      cause: 'One delivery failed 12 times over 24 hours. The person who made it is told',
      who: ['job'],
      operations: [],
      events: ['webhook.paused_itself'],
      refused_when: [],
      derived: true,
      source: '21 §25 row 18 and §25.1',
    },
    {
      from: ['failing', 'paused'],
      to: ['active'],
      cause:
        'An admin resumes it. Sending starts with the next event, and what was missed is read with `event.list`',
      who: ['admin'],
      operations: ['event.webhook_resume'],
      events: ['webhook.resumed'],
      refused_when: [],
      derived: true,
      source: '21 §25 row 18 and §25.1, 01 §8',
    },
  ],
  events: ['webhook.failing', 'webhook.paused_itself', 'webhook.resumed'],
  timers: [timer('webhook_delivery_tries'), timer('webhook_answer')],
  note: 'Chapter 21 says that only `event.webhook_resume` makes it `active` again. So a delivery that succeeds after a failed try leaves it `failing`, and `last_ok_at` says when one last arrived.',
  source: '21 §25 row 18, 01 §8',
} as const satisfies RecordMachine<WebhookState>;
