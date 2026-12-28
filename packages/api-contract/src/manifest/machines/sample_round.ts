/** Sample round. Chapter 21 section 18, with chapter 10 section 4.2. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const sampleRoundStates = [
  {
    key: 'planned',
    meaning: 'It has a time to open',
    seen: "`ProductAIAnswers`: the next round's day and what it will cost",
  },
  {
    key: 'open',
    meaning: 'Runs are being made',
    seen: '`ProductAIAnswers`: "sampling", with runs read against runs planned',
  },
  {
    key: 'closed',
    meaning: 'All runs are done, or 48 hours passed. The answers were read',
    seen: '`ProductAIAnswers`: the round in the grid, with its counts and cost',
    end: true,
  },
  {
    key: 'skipped',
    meaning: 'It could not open',
    seen: '`ProductAIAnswers`: a gap in the grid, with the reason',
    end: true,
  },
  {
    key: 'stopped',
    meaning: 'It was ended part-way',
    seen: '`ProductAIAnswers`: the round, marked partial, with what was read',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const sampleRoundStateSchema = z.enum(sampleRoundStates.map((state) => state.key));
export type SampleRoundState = z.infer<typeof sampleRoundStateSchema>;

/** `sample_rounds.state`. */
export const sampleRoundMachine = {
  record: 'Sample round',
  table: 'sample_rounds',
  state_column: 'state',
  initial: 'planned',
  states: sampleRoundStates,
  transitions: [
    {
      from: [],
      to: ['planned'],
      cause: 'The weekly schedule, or a person asks for an extra round',
      who: ['job', 'member'],
      who_when: 'The job for the weekly schedule, a member for an extra round',
      operations: ['sample.run'],
      events: ['round.planned'],
      refused_when: ['Called without `confirm: true`', 'The cost does not fit the budget'],
      source: '21 §18 row 1',
    },
    {
      from: ['planned'],
      to: ['open'],
      cause:
        "Its time comes, the prompt set's version is released, the budget covers it, and a sampling account is healthy",
      who: ['job'],
      operations: [],
      events: ['round.opened'],
      refused_when: [],
      source: '21 §18 row 2',
    },
    {
      from: ['planned'],
      to: ['skipped'],
      cause:
        'Its time comes and one of those does not hold: no released version, no budget, or no healthy sampling account',
      who: ['job'],
      operations: [],
      events: ['round.skipped'],
      refused_when: [],
      source: '21 §18 row 3',
    },
    {
      from: ['open'],
      to: ['closed'],
      cause: 'Every run is done or failed for good, or 48 hours passed',
      who: ['job'],
      operations: [],
      events: ['round.closed'],
      refused_when: [],
      source: '21 §18 row 4',
    },
    {
      from: ['open'],
      to: ['stopped'],
      cause: 'The budget ran out, a pause or `kill.browser` came on',
      who: ['job'],
      operations: [],
      events: ['round.stopped'],
      refused_when: [],
      source: '21 §18 row 5',
    },
  ],
  events: ['round.planned', 'round.opened', 'round.skipped', 'round.closed', 'round.stopped'],
  timers: [timer('sample_round_opening'), timer('sample_round_closing')],
  rules: [
    'Rounds open weekly, on Monday at 00:00 UTC unless the organization set another day.',
    'A window is the last four closed rounds. A share is shown only with its range, and a prompt with fewer than 6 good runs of 8 on an engine in the window is "thin" and shown as a count (10 §7).',
    "An extra round's answers are stored and shown, and never enter the window's figure.",
    'Until a version is released, the round that would use it is `skipped`, and rounds go on with the last released version if there is one.',
  ],
  source: '21 §18',
} as const satisfies RecordMachine<SampleRoundState>;
