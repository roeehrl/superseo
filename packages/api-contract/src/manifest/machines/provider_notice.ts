/** A notice from a provider about the platform's own sending. The values are in chapter 27 section 18. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const providerNoticeStates = [
  {
    key: 'new',
    meaning: 'It arrived and nobody has read it',
    seen: '`AdminAbuse`: what the providers say',
  },
  {
    key: 'read',
    meaning: 'An admin has read it',
    seen: '`AdminAbuse`: what the providers say',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const providerNoticeStateSchema = z.enum(providerNoticeStates.map((state) => state.key));
export type ProviderNoticeState = z.infer<typeof providerNoticeStateSchema>;

/** `provider_notices.state`. */
export const providerNoticeMachine = {
  record: 'Provider notice',
  table: 'provider_notices',
  state_column: 'state',
  initial: 'new',
  states: providerNoticeStates,
  transitions: [
    {
      from: [],
      to: ['new'],
      cause: "A provider sends a notice about the platform's own sending",
      who: ['provider'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '27 §18',
    },
    {
      from: ['new'],
      to: ['read'],
      cause: 'A platform admin reads the list',
      who: ['platform_admin'],
      operations: ['abuse.notice_list'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'Assumed: no operation marks a notice as read, and `abuse.notice_list` is the only one that shows it',
      source: '27 §18, 20',
    },
  ],
  events: [],
  timers: [],
  note: 'No chapter names an event.',
  source: '27 §18, 18b §5.3',
} as const satisfies RecordMachine<ProviderNoticeState>;
