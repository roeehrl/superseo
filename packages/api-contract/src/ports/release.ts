/**
 * The release step and the autonomy step. Chapter 01 section 3.1, chapter 23 sections 12, 12.1, 12.2 and 15,
 * chapter 24 section 7 and chapter 28 section 2.3.
 *
 * What a `person` line does is split in two. Its `request` says exactly what would go out. Its `run` makes
 * the effect, and the pipeline calls it only with a `ReleaseGrant`. A grant comes from two places: this
 * port's `decide` answered `released`, or this port's `redeem` found that a person approved the row. So no
 * handler of a `person` line can run before the release step has answered.
 */
import type { z } from 'zod';
import type { AutonomyRowKey, BreakpointKey } from '../manifest/guardrails.ts';
import type { standingTrips } from '../manifest/machines/standing_approval.ts';
import type { StandingKind } from '../manifest/standing-kinds.ts';
import type { approvalAnswerSchema, Refusal, releasedUnderSchema } from '../primitives/answer.ts';
import type { PortCall, RecordRef } from './call.ts';

export type StandingTripKey = (typeof standingTrips)[number]['key'];

/** Everything that decides what goes out. JSON, with ids and the exact final text. */
export type ReleasePayload = Readonly<Record<string, unknown>>;

/** One item that a `person` line asks to release. The columns of `approvals` that are not the step's own. */
export interface ReleaseItem<Payload extends ReleasePayload = ReleasePayload> {
  /**
   * The person is shown this and nothing else. Its hash is the SHA-256 of its canonical form: sorted keys,
   * no spare spaces, one Unicode form (NFC).
   */
  readonly payload: Payload;
  readonly product_id: string | null;
  readonly campaign_id?: string | null;
  readonly task_id?: string | null;
  readonly draft_version_id?: string | null;
  /** The record it is about when that is not a draft version: a sequence, a prompt set, an experiment. */
  readonly record?: RecordRef | null;
  /** The kind of standing approval that could cover it. Null for what none can ever cover (28 section 2.2). */
  readonly standing_kind: StandingKind | null;
  readonly text_kind?: string | null;
  readonly venue_id?: string | null;
  readonly account_id?: string | null;
  readonly mailbox_id?: string | null;
  readonly route?: 'api' | 'browser' | 'pull_request' | null;
  /** How many sends this one yes covers. 1 when it is left out. */
  readonly sends_total?: number;
  /**
   * The caller asks because a check found something. It is the reason that is stored where the release step has no
   * stronger one of its own, and with it a platform agent gives a person a text that failed (22 section 3).
   */
  readonly waits_because?: 'check';
  /** The caller's own words on why. The approval page shows them apart from the payload. */
  readonly note?: string | null;
}

/** What `run` of a `person` line is given: the approved payload, never the input of the call. */
export interface ApprovedItem<Payload extends ReleasePayload = ReleasePayload> {
  readonly approval_id: string;
  readonly kind: 'item' | 'standing' | 'breakpoint';
  readonly standing_approval_id: string | null;
  readonly payload: Payload;
  readonly payload_hash: string;
  readonly product_id: string | null;
  readonly record: RecordRef | null;
  readonly draft_version_id: string | null;
  /** When it may leave: now, after the hold, or at the next free slot. */
  readonly leaves_at: Date;
}

export type ReleaseDecision =
  | {
      readonly outcome: 'released';
      readonly released_under: z.infer<typeof releasedUnderSchema>;
      readonly item: ApprovedItem;
    }
  | { readonly outcome: 'pending_approval'; readonly approval: z.infer<typeof approvalAnswerSchema> }
  | { readonly outcome: 'refused'; readonly refusal: Refusal };

export interface Redeemed {
  readonly operation: string;
  readonly item: ApprovedItem;
  /**
   * `item`: what `request` of a `person` line described. `input`: the input of a call to another line, which
   * the autonomy step caught.
   */
  readonly payload_is: 'item' | 'input';
}

export interface ReleasePort<Trx = unknown> {
  /**
   * The six conditions of 23 section 12.1, in their order, for one item. Stores one row: of the kind
   * `standing` when all six hold, of the kind `item` with its `waits_because` otherwise. The same payload
   * asked for again answers the same open row. On the admin server it stores a row of `platform_approvals`
   * and never answers `released`: there the payload holds the input of the call, and `redeem` answers it
   * as the item, because `request` of an admin line gives its input as the payload.
   */
  decide(call: PortCall<Trx>, item: ReleaseItem): Promise<ReleaseDecision>;
  /**
   * For `approval.give`, `approval.approve` and the release of a request that a standing approval now
   * covers: the row that a person approved, with the operation that runs. It locks the row, compares the
   * hash of the stored payload, marks the row `used`, and throws a refusal when it is not `approved`.
   */
  redeem(call: PortCall<Trx>, approvalId: string): Promise<Redeemed>;
  /**
   * `decide`, `redeem` or the yes itself found that the stored payload no longer has its hash, and refused.
   * Closes the row, whose payload can never run, and writes the security event `approval_hash_mismatch`. The
   * pipeline calls it in a transaction of its own, after the refusal undid the first.
   */
  changed(call: PortCall<Trx>, approvalId: string): Promise<void>;
  /** One of the eight trips. Pauses each standing approval it holds for, and cancels its unsent items. */
  trip(
    call: PortCall<Trx>,
    trip: { trip: StandingTripKey; record: RecordRef },
  ): Promise<{ paused: string[] }>;
}

/** What a call acts on, for the autonomy table and the breakpoints. A handler gives what it knows. */
export interface ActsOn {
  readonly product_id?: string | null;
  readonly venue_id?: string | null;
  readonly account_id?: string | null;
  /** The rows of `lead_people` whom the call would write to. A text that is only written names nobody. */
  readonly person_ids?: readonly string[];
  readonly record?: RecordRef | null;
  /** What the call can cost at most, for `spend_over` and a paid collection above an amount. */
  readonly cost_micros?: number;
}

export type AutonomyDecision =
  | { readonly outcome: 'go' }
  | {
      /** A tightened row or a breakpoint caught it: a request of the kind `breakpoint` was stored. */
      readonly outcome: 'pending_approval';
      readonly caught_by: AutonomyRowKey | BreakpointKey;
      readonly approval: z.infer<typeof approvalAnswerSchema>;
    };

export interface AutonomyPort<Trx = unknown> {
  /**
   * Asked for every WRITE and DANGER call of a platform agent or of a person's coding agent, after the
   * confirm rule and before the release step. A person in the page is never asked about. It can only add a
   * wait. For a `person` line `item` is what its `request` described, and the stored request holds that
   * payload. For any other line `item` is null and the payload is `input`. `ReleasePort.redeem` reads both.
   */
  decide(
    call: PortCall<Trx>,
    asked: {
      input: Readonly<Record<string, unknown>>;
      acts_on: ActsOn;
      item: ReleaseItem | null;
    },
  ): Promise<AutonomyDecision>;
}
