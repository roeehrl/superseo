/** Prompt. Chapter 21 section 25, owned by chapter 10 sections 3 and 5.1. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const promptStates = [
  {
    key: 'pilot',
    meaning: 'New. It is sampled and shown, and is not in the headline figure, for its first four rounds',
    seen: null,
  },
  {
    key: 'active',
    meaning: 'It is in the headline figure',
    seen: null,
  },
  {
    key: 'retired',
    meaning: 'It is asked no more. It keeps its answers',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const promptStateSchema = z.enum(promptStates.map((state) => state.key));
export type PromptState = z.infer<typeof promptStateSchema>;

/** `prompts.state`. */
export const promptMachine = {
  record: 'Prompt',
  table: 'prompts',
  state_column: 'state',
  initial: 'pilot',
  states: promptStates,
  transitions: [
    {
      from: [],
      to: ['pilot'],
      cause: 'It is added to the draft of the next version',
      who: ['supervisor', 'member'],
      operations: ['sample.prompt_add'],
      events: [],
      refused_when: ["It holds a person's name, an email address or a customer's name"],
      derived: true,
      source: '10 §5.1',
    },
    {
      from: ['pilot'],
      to: ['active'],
      cause: 'Its first four rounds are over',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: '19 §12 step 5 shows `active` already when the set is released. 10 §5.1 owns the value: the first four rounds are `pilot`',
      source: '10 §5.1',
    },
    {
      from: ['pilot', 'active'],
      to: ['retired'],
      cause: 'It is retired in the draft of the next version',
      who: ['supervisor', 'member'],
      operations: ['sample.prompt_retire'],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §5.1',
    },
  ],
  events: [],
  timers: [],
  rules: ['A wording is never edited. It is retired, and a new prompt is added.'],
  note: 'No chapter names an event for a prompt.',
  source: '21 §25 row 5, 10 §3',
} as const satisfies RecordMachine<PromptState>;
