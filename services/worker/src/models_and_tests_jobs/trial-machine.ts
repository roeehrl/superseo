/**
 * What tries a product with a coding agent: a clean container, made for one trial and thrown away after it. Chapter
 * 10 section 5.6. It is an outside edge of the worker, so a job is given it as a part. Where a platform has none, a
 * trial says that nothing could be run.
 */
import type { TrialAgent } from '@superseo/api-contract/ops/main/source';
import type { costOf } from '@superseo/llm';

/** The tokens of one call, by kind. */
export type Usage = Parameters<typeof costOf>[1];

/** One thing that the agent did: a command, or a page it asked for. */
export interface TrialStep {
  readonly tool: string;
  /** The command, the address, or else what the tool was given. */
  readonly did: string;
  /** Null: it is not known how it went. */
  readonly failed: boolean | null;
  /** The end of what came back. Text from outside. */
  readonly answer: string;
}

/** One address that the container asked for. Inside an encrypted connection only the host is seen. */
export interface TrialRequest {
  readonly at: Date;
  readonly address: string;
  readonly was_allowed: boolean;
}

/** One call of the agent's model that is paid for. */
export interface TrialCall {
  readonly at: Date;
  /** As the provider names it. */
  readonly model: string;
  readonly usage: Usage;
  readonly cost_micros: number;
  readonly ms: number;
  /** False: it was broken off, and the usage is what is known of it. */
  readonly is_whole: boolean;
}

export interface TrialWork {
  readonly trial_id: string;
  readonly agent: TrialAgent;
  readonly model: string;
  readonly instruction: string;
  /** Run in the same container after the agent has ended. It decides. Null: nothing is checked. */
  readonly check_command: string | null;
  /** The product's own sites and its repository host. The names under each are open too. */
  readonly hosts: readonly string[];
  /** The agent is stopped when its model has cost this much. */
  readonly most_micros: number;
  /** What a call of its model costs. */
  readonly costOf: (model: string, usage: Usage) => number;
  /**
   * Keeps what this try has cost, so that no stop of the worker loses it: awaited before each call of the model, with
   * the least that call can cost counted in, and after it. `calls` are those that ended since it last succeeded.
   */
  readonly spending: (micros: number, calls: readonly TrialCall[]) => Promise<void>;
}

export type TrialEnding =
  /** The agent ended by itself. */
  | { readonly how: 'done'; readonly check: { readonly passed: boolean; readonly output: string } | null }
  /** It was stopped at a limit. */
  | { readonly how: 'too_dear' | 'too_long' }
  /** The agent never began: the fault is on this side and says nothing about the product. */
  | { readonly how: 'not_run'; readonly why: string }
  /** The worker had to stop. */
  | { readonly how: 'interrupted' };

export type TrialEnd = TrialEnding & {
  readonly cost_micros: number;
  /** The model that most of the money went to, as its provider names it. Null: none was asked. */
  readonly model: string | null;
  readonly duration_ms: number;
  readonly steps: readonly TrialStep[];
  readonly requests: readonly TrialRequest[];
  /** What the agent printed. Text from outside. */
  readonly output: string;
};

export interface TrialMachine {
  /**
   * Runs one trial to its end and leaves nothing behind. It throws only where the machine itself is out of reach.
   * What an earlier try of the same trial left behind is taken away first.
   */
  run(work: TrialWork, signal: AbortSignal): Promise<TrialEnd>;
}

declare module '../context.ts' {
  interface WorkerParts {
    /** Runs the trials of coding agents. Left out: this platform has no machine for them. */
    readonly trials?: TrialMachine;
  }
}
