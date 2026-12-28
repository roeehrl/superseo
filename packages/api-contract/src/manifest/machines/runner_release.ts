/** A release of the runner. Chapter 24 section 11, the values in chapter 27 section 18. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const runnerReleaseStates = [
  {
    key: 'offered',
    meaning: 'Runners on its channel may install it',
    seen: '`AdminRunners`: the release and the channel it is offered on',
  },
  {
    key: 'withdrawn',
    meaning: 'Runners are no longer offered it',
    seen: '`AdminRunners`: withdrawn',
    end: true,
  },
] as const satisfies readonly MachineState[];

export const runnerReleaseStateSchema = z.enum(runnerReleaseStates.map((state) => state.key));
export type RunnerReleaseState = z.infer<typeof runnerReleaseStateSchema>;

/** `releases.state`. */
export const runnerReleaseMachine = {
  record: 'Runner release',
  table: 'releases',
  state_column: 'state',
  initial: 'offered',
  states: runnerReleaseStates,
  transitions: [
    {
      from: [],
      to: ['offered'],
      cause: 'The platform owner offers a signed release on a channel',
      who: ['platform_admin'],
      who_when: 'The platform owner',
      operations: ['release.runner_publish'],
      events: [],
      refused_when: ['Its signature does not check', 'Called without `confirm: true`'],
      derived: true,
      source: '20, 18b',
    },
    {
      from: ['offered'],
      to: ['withdrawn'],
      cause: 'The platform owner withdraws it',
      who: ['platform_admin'],
      who_when: 'The platform owner',
      operations: ['release.runner_withdraw'],
      events: [],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '20, 18b',
    },
  ],
  events: [],
  timers: [],
  note: 'Only a row of the kind `runner` has a state. A release of the servers, the web app or the phone app is recorded with `release.record` and has none.',
  source: '27 §18, 25 §6',
} as const satisfies RecordMachine<RunnerReleaseState>;
