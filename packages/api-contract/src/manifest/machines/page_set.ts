/** Page set. Chapter 21 section 25, owned by chapter 09 sections 3 and 5.2. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const pageSetStates = [
  {
    key: 'proposed',
    meaning: 'A template, a dataset and a pilot size are proposed',
    seen: null,
  },
  {
    key: 'pilot',
    meaning:
      '25 to 50 pages are out. A person reads ten of them, and the Analyst checks indexing and impressions',
    seen: null,
  },
  {
    key: 'expanding',
    meaning: "The pilot's review is recorded and the next batches go out",
    seen: null,
  },
  {
    key: 'frozen',
    meaning: 'The kill rule applies: no new page is made',
    seen: null,
  },
  {
    key: 'retired',
    meaning: 'Its pages are improved into others or removed',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const pageSetStateSchema = z.enum(pageSetStates.map((state) => state.key));
export type PageSetState = z.infer<typeof pageSetStateSchema>;

/** `page_sets.state`. */
export const pageSetMachine = {
  record: 'Page set',
  table: 'page_sets',
  state_column: 'state',
  initial: 'proposed',
  states: pageSetStates,
  transitions: [
    {
      from: [],
      to: ['proposed'],
      cause: 'A set is planned',
      who: ['supervisor', 'member'],
      operations: ['source.page_set_update'],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §5.2',
    },
    {
      from: ['proposed'],
      to: ['pilot'],
      cause: 'The pilot starts, with 25 to 50 pages',
      who: ['supervisor', 'member'],
      operations: ['source.page_set_update'],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §5.2',
    },
    {
      from: ['pilot'],
      to: ['expanding'],
      cause: "The pilot's review is recorded and the person accepts the next step",
      who: ['member'],
      operations: ['source.page_set_update'],
      events: [],
      refused_when: ['No review of the pilot is recorded'],
      derived: true,
      note: 'It is never taken by default. With no answer the set stays a pilot, however long the wait',
      source: '09 §5.2',
    },
    {
      from: ['pilot', 'expanding'],
      to: ['frozen'],
      cause: 'The kill rule applies: a pilot that gets no impressions',
      who: ['supervisor', 'member'],
      who_when: 'The supervisor on the kill rule',
      operations: ['source.page_set_update'],
      events: [],
      refused_when: [],
      derived: true,
      source: '09 §12',
    },
    {
      from: ['frozen'],
      to: ['expanding'],
      cause: 'The set was improved and its review is recorded',
      who: ['member'],
      operations: ['source.page_set_update'],
      events: [],
      refused_when: ['No review of the pilot is recorded'],
      derived: true,
      note: 'The kill rule is "improve or remove". This is the first half',
      source: '09 §12',
    },
    {
      from: ['proposed', 'pilot', 'expanding', 'frozen'],
      to: ['retired'],
      cause: 'The set is given up, and its pages are removed',
      who: ['member'],
      operations: ['source.page_set_update'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The second half of the kill rule',
      source: '09 §12',
    },
  ],
  events: [],
  timers: [],
  note: 'Chapter 09 fixes only how a set leaves `pilot` and what the kill rule does. The other changes follow from the order of its values. No chapter names an event.',
  source: '21 §25 row 4, 09 §3',
} as const satisfies RecordMachine<PageSetState>;
