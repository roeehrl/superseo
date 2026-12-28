/** The checks of chapter 23. Implemented by packages/guardrails. */
import type { GuardrailCheckKey, GuardrailFlagKey } from '../manifest/guardrails.ts';
import type { PortCall, RecordRef } from './call.ts';

export interface CheckedText {
  /** A stored version, whose task, place, route and language the checks read themselves. */
  readonly draft_version_id: string;
}

export interface CheckResult {
  readonly check: GuardrailCheckKey;
  readonly state: 'pass' | 'warn' | 'fail' | 'not_run';
  readonly flags: readonly {
    readonly flag: GuardrailFlagKey;
    /** The words it points at, as they stand in the text. */
    readonly words: string;
    readonly text: string;
    readonly can_override: boolean;
  }[];
}

export interface GuardrailPort<Trx = unknown> {
  /** Runs the checks that need no model at once, stores their rows, and queues `draft.run_checks` for the rest. */
  check(call: PortCall<Trx>, text: CheckedText): Promise<readonly CheckResult[]>;
  /**
   * A fact, a never-say entry or a names rule changed. Marks the check results of every waiting draft that
   * it touches as stale and queues their checks again. Answers how many drafts those are.
   */
  sheetChanged(
    call: PortCall<Trx>,
    change: { record: RecordRef; product_id: string | null },
  ): Promise<{ drafts: number }>;
  /** The same count without the change, for the `would` of a call that has no `confirm` yet. */
  waitingDrafts(
    call: PortCall<Trx>,
    change: { record: RecordRef | null; product_id: string | null },
  ): Promise<{ drafts: number }>;
}
