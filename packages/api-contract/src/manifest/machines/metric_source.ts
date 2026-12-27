/** Source of numbers. Chapter 21 section 25, owned by chapter 15 section 4.1. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const metricSourceStates = [
  {
    key: 'ok',
    meaning: 'Its last run was good',
    seen: null,
  },
  {
    key: 'late',
    meaning: 'A run failed and no good run followed yet',
    seen: null,
  },
  {
    key: 'at_risk',
    meaning: "A quarter of the source's memory has passed with no good run, and days will be lost",
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const metricSourceStateSchema = z.enum(metricSourceStates.map((state) => state.key));
export type MetricSourceState = z.infer<typeof metricSourceStateSchema>;

/** `metric_sources.state`. */
export const metricSourceMachine = {
  record: 'Source of numbers',
  table: 'metric_sources',
  state_column: 'state',
  initial: 'ok',
  states: metricSourceStates,
  transitions: [
    {
      from: [],
      to: ['ok'],
      cause: 'Collection starts. It takes everything the source still has',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The chapter does not name the first value',
      source: '15 §4.1',
    },
    {
      from: ['ok'],
      to: ['late'],
      cause: 'A run failed',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '15 §4.1',
    },
    {
      from: ['ok', 'late'],
      to: ['at_risk'],
      cause:
        "A quarter of the source's memory passed with no good run: 3 days for GitHub, 9 for Apple. A task is queued and a `stop` notice is sent",
      who: ['job'],
      operations: [],
      events: ['metric_source.at_risk', 'task.created', 'notice.sent'],
      refused_when: [],
      derived: true,
      source: '15 §4.1',
    },
    {
      from: ['late', 'at_risk'],
      to: ['ok'],
      cause: 'A good run. `last_ok_at` is set',
      who: ['job'],
      operations: ['metric.collect'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The operation runs it on demand',
      source: '15 §4.1',
    },
  ],
  events: ['metric_source.at_risk', 'task.created', 'notice.sent'],
  timers: [timer('metric_source_retry'), timer('metric_source_at_risk')],
  note: 'The chapters write the values as words: ok, late, at risk. The key of the last is written `at_risk` here, in the form of the other states. No chapter names an event for a source: `metric_source.at_risk` is what its notice is made from.',
  source: '21 §25 row 14, 15 §4.1',
} as const satisfies RecordMachine<MetricSourceState>;
