/**
 * The form of a state machine, for the records of chapter 21 sections 10 to 17.
 *
 * A machine is the tables of its section as data. The sentences are the chapter's own. What the chapter
 * gives in a state table or in its text and not as a row of a transition table is marked `derived`, and a
 * `note` says where it is read from, or how two chapters were brought together.
 */
import { z } from 'zod';
import type { AdminOperationName, MainOperationName } from '../../registry/index.ts';

/** Who may cause a change. The words of chapter 21 section 1, in its order. */
export const machineActors = [
  { key: 'viewer', means: 'A person with at least the role Viewer, or their coding agent within its level' },
  { key: 'member', means: 'A person with at least the role Member, or their coding agent within its level' },
  { key: 'admin', means: 'A person with at least the role Admin, or their coding agent within its level' },
  { key: 'owner', means: 'A person with the role Owner, or their coding agent within its level' },
  { key: 'person_only', means: 'A person in their own session. The line is `agents: never` (D34)' },
  {
    key: 'supervisor',
    means: "The product's supervisor, a platform agent. It records what subagents return",
  },
  {
    key: 'operator',
    means: 'The Operator agent inside a browser session (22 §3, §14)',
  },
  { key: 'job', means: 'A worker job with no model: the sweep, a collector, the mail sync, the notifier' },
  { key: 'sender', means: 'The job that sends an approved payload by its route' },
  { key: 'broker', means: 'The browser broker, in the cloud or in a runner' },
  { key: 'provider', means: 'A signed notice from a provider, such as a merged pull request' },
  { key: 'client', means: 'An MCP client, in the sign-in flow of chapter 24 section 5' },
  {
    key: 'platform_admin',
    means: 'A platform admin in the admin app, or their coding agent on the admin server',
  },
  {
    key: 'release_step',
    means: 'The release step of the pipeline, which releases an item under a standing approval (21 §8.1)',
  },
] as const satisfies readonly { key: string; means: string }[];

export const machineActorSchema = z.enum(machineActors.map((actor) => actor.key));
export type MachineActor = z.infer<typeof machineActorSchema>;

export interface MachineState<State extends string = string> {
  readonly key: State;
  /** The chapter's words for it, where they are more than the key. */
  readonly label?: string;
  readonly meaning: string;
  /** What a person sees, or null where the chapter gives no such column. */
  readonly seen: string | null;
  /** When it is left, or what comes next, where the chapter has that column. */
  readonly left?: string;
  /** Nothing leaves it. */
  readonly end?: true;
}

/** A state that lies beside the machine and leaves the record's own state as it is. */
export interface MachineSideState {
  readonly key: string;
  readonly label: string;
  /** The field or the table that holds it. */
  readonly held_in: string;
  readonly source: string;
}

export interface MachineTransition<State extends string = string, Side extends string = string> {
  /** Empty when the record is made. "Any" is written out, without the end states. */
  readonly from: readonly State[];
  readonly to: readonly State[];
  /**
   * Which of `to` it is, when it follows from the record: `same` keeps the state, `before` returns to the
   * state the record had, `other` is any state but the one it is in.
   */
  readonly lands?: 'same' | 'before' | 'other';
  /** A condition on the start or the end that is not a state of this machine. */
  readonly from_when?: string;
  readonly to_when?: string;
  /** The side state the record has to be in, and the one it enters. */
  readonly leaves_side?: Side;
  readonly enters_side?: Side;
  readonly cause: string;
  readonly who: readonly MachineActor[];
  readonly who_when?: string;
  /** The operations that make the change. Empty for a job's own change. */
  readonly operations: readonly (MainOperationName | AdminOperationName)[];
  readonly events: readonly string[];
  /** The guard: each reason to refuse, besides a state that is not in `from`. */
  readonly refused_when: readonly string[];
  readonly derived?: true;
  readonly note?: string;
  /** Chapter, section and row of its table. */
  readonly source: string;
}

export interface MachineDuration {
  readonly unit: 'second' | 'minute' | 'hour' | 'day' | 'week';
  /** More than one for a timer that goes off more than once. */
  readonly counts: readonly number[];
}

export interface MachineTimer {
  readonly key: string;
  readonly starts: string;
  /** The chapter's words for how long. */
  readonly value: string;
  /** The same as a number, or null for a time that is read from a record. */
  readonly lasts: MachineDuration | null;
  /** What happens when it comes due. */
  readonly result: string;
  /** The field that stores the time, where a chapter names it. */
  readonly field: string | null;
  readonly status: 'decided' | 'proposed' | 'assumed' | 'other_chapter';
  readonly note?: string;
  readonly source: string;
}

export interface Machine<State extends string = string, Side extends string = string> {
  /** The record, in the words of chapter 21. */
  readonly record: string;
  readonly table: string;
  /** Null where chapter 27 gives the table no such column. */
  readonly state_column: string | null;
  readonly initial: State;
  readonly states: readonly MachineState<State>[];
  readonly side_states?: readonly (MachineSideState & { readonly key: Side })[];
  readonly transitions: readonly MachineTransition<State, Side>[];
  /** Every event the transitions raise, once each. */
  readonly events: readonly string[];
  readonly timers: readonly MachineTimer[];
  /** What else holds, in the chapter's sentences. */
  readonly rules?: readonly string[];
  readonly note?: string;
  readonly source: string;
}

function reaches(transition: MachineTransition, from: string | null, to: string): boolean {
  if (!transition.to.includes(to)) return false;
  if (from === null) return transition.from.length === 0;
  if (!transition.from.includes(from)) return false;
  if (transition.lands === 'same') return from === to;
  if (transition.lands === 'other') return from !== to;
  return true;
}

/**
 * The rows that allow a change between two states, or that make the record in `to` when `from` is null. No
 * row means that the change is refused with the reason `state` (chapter 21 section 1).
 */
export function machineTransitions<State extends string, Side extends string>(
  machine: Machine<State, Side>,
  from: NoInfer<State> | null,
  to: NoInfer<State>,
): readonly MachineTransition<State, Side>[] {
  return machine.transitions.filter((transition) => reaches(transition, from, to));
}

/** The rows that start in a state. */
export function machineTransitionsFrom<State extends string, Side extends string>(
  machine: Machine<State, Side>,
  from: NoInfer<State>,
): readonly MachineTransition<State, Side>[] {
  return machine.transitions.filter((transition) => transition.from.includes(from));
}

export function machineState<State extends string>(
  machine: Machine<State>,
  key: NoInfer<State>,
): MachineState<State> {
  const state = machine.states.find((entry) => entry.key === key);
  if (state === undefined) throw new Error(`Not a state of ${machine.record}: ${key}`);
  return state;
}
