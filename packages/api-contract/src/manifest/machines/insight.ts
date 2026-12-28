/** Insight. Chapter 21 section 19. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const insightStates = [
  {
    key: 'new',
    meaning: 'From the latest reading',
    seen: '`Insights`: the sentence, its evidence, how sure it is, the other explanations',
  },
  {
    key: 'disputed',
    meaning: 'A person objected',
    seen: '`Insights`: "disputed", with the objection. The Analyst reads it again',
  },
  {
    key: 'dismissed',
    meaning: 'Seen and not acted on',
    seen: '`Insights`: under earlier insights',
  },
  {
    key: 'acted',
    meaning: 'A revision that rests on it was accepted',
    seen: '`Insights`: a link to the revision',
    end: true,
  },
  {
    key: 'superseded',
    meaning: 'A later reading replaced it',
    seen: '`Insights`: under earlier insights, with the one that replaced it',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const insightStateSchema = z.enum(insightStates.map((state) => state.key));
export type InsightState = z.infer<typeof insightStateSchema>;

/** `insights.state`. */
export const insightMachine = {
  record: 'Insight',
  table: 'insights',
  state_column: 'state',
  initial: 'new',
  states: insightStates,
  transitions: [
    {
      from: [],
      to: ['new'],
      cause: 'The Analyst returns',
      who: ['supervisor'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [
        'A value in it does not point at a stored number',
        "A search verdict falls inside a core update's freeze",
      ],
      source: '21 §19 row 1',
    },
    {
      from: ['new'],
      to: ['disputed'],
      cause: 'A person objects',
      who: ['member'],
      operations: ['insight.dispute'],
      events: ['insight.disputed'],
      refused_when: [],
      source: '21 §19 row 2',
    },
    {
      from: ['disputed'],
      to: ['new', 'superseded'],
      cause: 'The Analyst reads it again',
      who: ['supervisor'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [],
      source: '21 §19 row 3',
    },
    {
      from: ['new'],
      to: ['dismissed'],
      cause: 'A person dismisses it',
      who: ['member'],
      operations: ['insight.dismiss'],
      events: ['insight.dismissed'],
      refused_when: [],
      source: '21 §19 row 4',
    },
    {
      from: ['new', 'dismissed'],
      to: ['superseded'],
      cause: 'The next reading',
      who: ['supervisor'],
      operations: ['insight.save'],
      events: ['insight.superseded'],
      refused_when: [],
      source: '21 §19 row 5',
    },
    {
      from: ['new'],
      to: ['acted'],
      cause: 'A revision that rests on it was accepted',
      who: ['member', 'job'],
      who_when: 'The job when the revision is accepted by default',
      operations: ['revision.accept'],
      events: ['revision.accepted'],
      refused_when: [],
      derived: true,
      note: 'The transition table has no row for it. The event is the one of the revision',
      source: '21 §19, the state table and the diagram',
    },
    {
      from: [],
      to: ['new'],
      cause: 'A person, or their coding agent, saves one',
      who: ['member'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [
        'A value in it does not point at a stored number',
        "A search verdict falls inside a core update's freeze",
      ],
      derived: true,
      note: 'The transition table names the Supervisor alone. 20 §3 gives `insight.save` the role Member',
      source: '20 §3',
    },
    {
      from: ['disputed'],
      to: ['new', 'superseded'],
      cause: 'A person, or their coding agent, reads it again',
      who: ['member'],
      operations: ['insight.save'],
      events: ['insight.saved'],
      refused_when: [],
      derived: true,
      note: 'The transition table names the Supervisor alone. 20 §3 gives `insight.save` the role Member',
      source: '20 §3',
    },
    {
      from: ['new', 'dismissed'],
      to: ['superseded'],
      cause: 'One that a person saved replaces it',
      who: ['member'],
      operations: ['insight.save'],
      events: ['insight.superseded'],
      refused_when: [],
      derived: true,
      note: 'The transition table names the Supervisor alone. 20 §3 gives `insight.save` the role Member',
      source: '20 §3',
    },
  ],
  events: [
    'insight.saved',
    'insight.disputed',
    'insight.dismissed',
    'insight.superseded',
    'revision.accepted',
  ],
  timers: [timer('reading_due')],
  note: '15 §5 says that an insight is reopened when a value behind it moved at the next reading. Chapter 21 has no row for that, and wins: the next reading supersedes it.',
  source: '21 §19',
} as const satisfies RecordMachine<InsightState>;
