/**
 * What the machines of chapter 21 sections 2 to 9 hold beside the form of `shape.b.ts`: a key for each
 * transition, the job, the timer and the event behind it, the setting of each timer, the changes that leave
 * the state as it is, and the decision that is taken by default.
 *
 * The words are the chapter's own sentences, with "21 §8.1" where the chapter writes "§8.1". The key of a
 * transition, of a timer and of a kept change is a handle of this manifest, because the chapter gives them
 * none. Everything else is a name of the design.
 */
import type { MainOperationName } from '../../registry/index.ts';
import type { Machine, MachineActor, MachineDuration, MachineTimer, MachineTransition } from './shape.b.ts';

/** What is behind an actor. A `timer` is a stored time that the sweep acts on (21 §1). */
export type ActorKind = 'person' | 'agent' | 'platform_code' | 'timer' | 'outside';

export const machineActorKinds = {
  viewer: ['person', 'agent'],
  member: ['person', 'agent'],
  admin: ['person', 'agent'],
  owner: ['person', 'agent'],
  person_only: ['person'],
  supervisor: ['agent'],
  operator: ['agent'],
  job: ['platform_code', 'timer'],
  sender: ['platform_code'],
  broker: ['platform_code'],
  provider: ['outside'],
  client: ['outside'],
  platform_admin: ['person', 'agent'],
  release_step: ['platform_code'],
} as const satisfies Record<MachineActor, readonly ActorKind[]>;

export interface KeyedTransition<State extends string = string> extends MachineTransition<State> {
  readonly key: string;
  readonly operations: readonly MainOperationName[];
  /** The person must be one the approver rule allows (D45). */
  readonly by_approver_rule?: true;
  /** The record is deleted. `to` is empty. */
  readonly deletes?: true;
  /** The job that makes the change, where chapter 21 names it. */
  readonly job?: 'sweep.timers' | 'decision.default' | 'standing.expire';
  /** The timers of this machine that cause it when they come due, by their keys. */
  readonly timers?: readonly string[];
  /** The events it follows from. */
  readonly on_events?: readonly string[];
}

/** Something that acts on the record, or a time that passes, and leaves its state as it is. */
export interface KeptChange<State extends string = string> {
  readonly key: string;
  readonly in: readonly State[];
  readonly cause: string;
  readonly operations: readonly MainOperationName[];
  readonly events: readonly string[];
  readonly source: string;
  readonly note?: string;
}

export interface TimerSetting {
  /** `table.field` that holds the value in force. */
  readonly stored_in: string;
  /** The operations that set it. Empty where no operation of the main registry does. */
  readonly operations: readonly MainOperationName[];
  readonly least: MachineDuration | null;
  readonly most: MachineDuration | null;
}

export interface SetTimer extends MachineTimer {
  /** `lasts` is counted back from the moment in `starts`. */
  readonly before?: true;
  /** It goes off again and again at this distance, for as long as `lasts`. */
  readonly every?: MachineDuration;
  /** A time of day in the organization's time zone. */
  readonly at?: string;
  /** What changes the value. Null: it is fixed, or the record holds the date itself. */
  readonly setting: TimerSetting | null;
  readonly events: readonly string[];
}

/** What happens to a decision that nobody answers: chapter 21 section 26. */
export interface MachineDecision<State extends string = string> {
  readonly waits_in: State;
  readonly default_actions: readonly ('accept' | 'wait')[];
  readonly default_when: string;
  readonly at_answer_by: string;
  readonly undo_until: string;
  readonly source: string;
}

export interface KeyedMachine<State extends string = string> extends Machine<State> {
  readonly transitions: readonly KeyedTransition<State>[];
  readonly timers: readonly SetTimer[];
  readonly kept: readonly KeptChange<State>[];
  /** Null where no decision on the record is ever taken by default. */
  readonly decision: MachineDecision<State> | null;
  /** What else holds, in the chapter's sentences. */
  readonly rules: readonly string[];
}

function found<Entry>(entry: Entry | undefined, record: string, key: string): Entry {
  if (entry === undefined) throw new Error(`Not in the machine of ${record}: ${key}`);
  return entry;
}

export const keyedTransition = <State extends string>(
  machine: KeyedMachine<State>,
  key: string,
): KeyedTransition<State> =>
  found(
    machine.transitions.find((transition) => transition.key === key),
    machine.record,
    key,
  );

export const machineTimer = <State extends string>(machine: KeyedMachine<State>, key: string): SetTimer =>
  found(
    machine.timers.find((timer) => timer.key === key),
    machine.record,
    key,
  );
