/**
 * What the machines of chapter 21 sections 18 to 28 hold beside the form of `shape.b.ts`: the job behind a
 * change, and the timers as entries of `timers.ts`.
 *
 * Chapter 21 gives most records of section 25 no table of changes. Their changes are read from the chapter
 * that owns the record and are marked `derived`. The note of one says so where a chapter is silent.
 */
import type { EventName } from '../events.ts';
import type { RunsAloneJob, TimerEntry } from '../timers.ts';
import type { Machine, MachineTransition } from './shape.b.ts';

export interface RecordTransition<State extends string = string> extends MachineTransition<State> {
  /** The person must be one the approver rule allows (D45). */
  readonly by_approver_rule?: true;
  /** The job kind that makes the change, where chapter 21 names one. Without it a job is the sweep or a job of the record's own engine. */
  readonly job?: RunsAloneJob;
  readonly events: readonly EventName[];
}

export interface RecordMachine<State extends string = string> extends Machine<State> {
  readonly state_column: string;
  readonly transitions: readonly RecordTransition<State>[];
  readonly events: readonly EventName[];
  readonly timers: readonly TimerEntry[];
}
