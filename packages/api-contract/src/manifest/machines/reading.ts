/** Reading. Chapter 21 section 25, owned by chapter 15 sections 3 and 5. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const readingStates = [
  {
    key: 'due',
    meaning: 'Its block closed, or will, and it was not read yet',
    seen: null,
  },
  {
    key: 'read',
    meaning: 'The Analyst read it, 7 days after the block closed',
    seen: null,
  },
  {
    key: 'read_again',
    meaning: 'It was read once more at the next reading',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const readingStateSchema = z.enum(readingStates.map((state) => state.key));
export type ReadingState = z.infer<typeof readingStateSchema>;

/** `readings.state`. */
export const readingMachine = {
  record: 'Reading',
  table: 'readings',
  state_column: 'state',
  initial: 'due',
  states: readingStates,
  // A member may save an insight as well: 20 section 3 gives `insight.save` the role Member.
  transitions: [
    {
      from: [],
      to: ['due'],
      cause: 'A block of 28 days begins',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The chapter does not say when the row is made',
      source: '15 §5',
    },
    {
      from: ['due'],
      to: ['read'],
      cause: 'The Analyst reads the block. `read_at` is set',
      who: ['supervisor', 'member'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [],
      derived: true,
      source: '15 §5',
    },
    {
      from: ['read'],
      to: ['read_again'],
      cause: 'At the next reading the block before is read once more',
      who: ['supervisor', 'member'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [],
      derived: true,
      source: '15 §5',
    },
  ],
  events: ['insight.saved'],
  timers: [timer('reading_due'), timer('reading_made')],
  note: 'The chapters write the values as words: due, read, read again. The key of the last is written `read_again` here. No chapter names an event for a reading: the events are those of its insights.',
  source: '21 §25 row 15, 15 §3',
} as const satisfies RecordMachine<ReadingState>;
