/**
 * What "Runs alone until" is worked out from, and what comes out of it. Chapter 28 section 6 and chapter 21
 * section 28. `rows.ts` reads the first, `streams.ts` and `dates.ts` work out the second, with no database.
 */
import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { StreamStop, streamStopped } from '@superseo/api-contract/manifest/machines/runway';
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import type { MainOperationName } from '@superseo/api-contract/registry';

/** Why a part of a stream does not go on now. */
export type StoppedWhy = (typeof streamStopped)[number]['key'];

/** The one thing a person can do now. */
export interface Move {
  /** One sentence, for a notice and for the mark on the line. */
  readonly words: string;
  readonly operation: MainOperationName | null;
  readonly record: { readonly kind: string; readonly id: string } | null;
}

export interface End {
  readonly why: StreamStop;
  readonly at: Date;
  readonly move: Move;
}

/** Who it waits for: a membership, or, with none, whoever may approve. */
export interface Held {
  readonly why: StoppedWhy;
  readonly member_id: string | null;
  readonly move: Move;
}

/** One kind of planned outward work of one product in one place, as it stands. */
export interface Stream {
  readonly key: string;
  readonly work: string;
  readonly name: string;
  readonly product_id: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  /** Something of it goes on now. */
  readonly runs: boolean;
  /** What can stop what goes on, the earliest first. Empty: no end of it is known. */
  readonly ends: readonly End[];
  /** What has stopped already, or waits. */
  readonly held: readonly Held[];
}

/** A stream as `products.streams` holds it. The notifier reads the first six. */
export interface StoredStream {
  readonly key: string;
  readonly name: string;
  readonly until: string | null;
  readonly stopped: boolean;
  readonly why: string | null;
  readonly waits_for: string | null;
  readonly work: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly move: Move | null;
  readonly ends: readonly { readonly why: string; readonly at: string }[];
  readonly held: readonly { readonly why: string; readonly waits_for: string; readonly move: Move }[];
  /** Since when its date is less than 2 days away: `runway.low` is written once for that time. */
  readonly low_since: string | null;
}

/** `first_stop` of a product and of the organization. The notifier reads the first four. */
export interface StoredFirstStop {
  readonly stream: string;
  readonly name: string;
  readonly why: string;
  readonly move: string;
  readonly at: string;
  readonly product_id: string;
  readonly operation: string | null;
  readonly record: Move['record'];
}

export interface ProductRow {
  readonly id: string;
  readonly name: string;
  readonly paused: boolean;
}

export interface PlaceRow {
  readonly id: string;
  readonly name: string;
  readonly text_tier: TextTier;
  readonly verified: boolean;
  readonly directory_kind: string | null;
  readonly paused: boolean;
  /** The accounts for which "Let the platform post here as me" is on. */
  readonly posts_as: ReadonlySet<string>;
  /** The tier on the organization's own channel there, and the accounts whose channel it is. */
  readonly own_channel_tier: TextTier | null;
  readonly own_channels: ReadonlySet<string>;
}

export interface ConnectionRow {
  readonly id: string;
  readonly provider: string;
  readonly label: string;
  readonly owner_id: string | null;
  readonly state: string;
  /** SuperSEO switched its provider off for everybody. */
  readonly switched_off: boolean;
  /** When its access ends, where only a person can renew it. */
  readonly ends_at: Date | null;
}

export interface AccountRow {
  readonly id: string;
  readonly venue_id: string;
  readonly network: string;
  readonly handle: string;
  readonly owner_id: string | null;
  readonly connection_id: string | null;
  readonly never_used: boolean;
  readonly paused: boolean;
  readonly runs_on: string;
  /** The platform may enter the code that a sign-in asks for. */
  readonly signs_in_itself: boolean;
  readonly profiles: readonly {
    readonly place: string;
    readonly state: string;
    readonly ends_at: Date | null;
  }[];
}

export interface MailboxRow {
  readonly id: string;
  readonly address: string;
  readonly owner_id: string;
  readonly connection_id: string | null;
  readonly state: string;
  readonly consent_ends_at: Date | null;
  readonly cap_today: number;
  /** The days of the week it sends on. 1 is Monday. */
  readonly days: readonly number[];
  /** The platform's own switch for this mailbox is on. */
  readonly stopped_by_platform: boolean;
}

export interface StandingRow {
  readonly id: string;
  readonly product_id: string;
  readonly kind: string;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string;
  readonly scope: unknown;
  readonly fingerprint: string;
  readonly state: string;
  readonly starts_at: Date | null;
  readonly ends_at: Date;
  readonly budget_micros: number;
  readonly spent_micros: number;
  readonly given_by: string | null;
}

export interface TaskRow {
  readonly id: string;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly plan_item_id: string | null;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly kind: string;
  readonly route: TaskRoute | null;
  readonly due_date: string;
  /** Minutes of the day. Null: any time of it. */
  readonly due_minutes: number | null;
  readonly state: string;
  readonly queue_group: string | null;
  readonly owner_id: string | null;
  /** The sequence that the task releases, when it is about one that has a row of its own here. */
  readonly sequence_id: string | null;
  readonly text_kind: string | null;
  readonly fields: readonly string[];
  readonly written_by_agent: boolean;
  /** False: it answers a thread that somebody else began, so the tier of the place holds and not that of the own channel. */
  readonly in_own_channel: boolean;
  readonly review: { readonly stars: number; readonly kind: string | null; readonly hostile: boolean } | null;
  /** Its newest request. */
  readonly approval: { readonly id: string; readonly state: string } | null;
  /** A step that only a person takes and that it comes after. */
  readonly after: { readonly id: string; readonly owner_id: string | null } | null;
}

export interface EnrollmentRow {
  readonly step_sent: number;
  readonly next_send_at: Date | null;
  /** The planned times of its messages, by their position. */
  readonly planned: ReadonlyMap<number, Date>;
}

export interface SequenceRow {
  readonly id: string;
  readonly product_id: string;
  readonly campaign_id: string | null;
  readonly mailbox_id: string | null;
  readonly name: string;
  readonly lead_kind: string;
  readonly state: string;
  readonly cap_per_day: number;
  readonly not_before: Date | null;
  readonly not_after: Date | null;
  readonly approval_id: string | null;
  /** `wait_days` of its steps in their order. */
  readonly waits: readonly number[];
  /** Those who still get a step. Who is away, or was stopped, is not among them. */
  readonly enrollments: readonly EnrollmentRow[];
}

export interface BudgetRow {
  readonly id: string;
  readonly subject: string;
  readonly product_id: string | null;
  readonly campaign_id: string | null;
  readonly amount_micros: number;
  /** Spent since the first of the month. */
  readonly spent_micros: number;
  /** What a day cost lately. */
  readonly per_day_micros: number;
}

/** A record that waits for a person and is not decided by default. */
export interface DecisionRow {
  readonly kind: 'campaign' | 'plan_item' | 'audience';
  readonly id: string;
  /** What depends on it: for an audience the campaigns that write to it. */
  readonly campaign_ids: readonly string[];
}

export interface PromptSetRow {
  readonly id: string;
  readonly product_id: string;
  readonly version: number;
  readonly state: string;
  readonly ends_on: string | null;
  readonly waits: boolean;
  readonly by_agent: boolean;
  readonly engines: readonly string[];
}

/** A connection that a product's numbers or listings are read through. */
export interface SourceRow {
  readonly product_id: string;
  readonly connection_id: string;
}

export interface OverdueExperimentRow {
  readonly id: string;
  readonly product_id: string;
  readonly store: string;
  readonly venue_id: string | null;
  readonly task_id: string;
  readonly owner_id: string | null;
  readonly read_after: string;
}

export interface Rows {
  readonly now: Date;
  readonly time_zone: string;
  /** Who holds everything that leaves. */
  readonly outbound_paused_by: 'organization' | 'platform' | null;
  readonly browser_stopped: boolean;
  readonly products: readonly ProductRow[];
  readonly places: ReadonlyMap<string, PlaceRow>;
  readonly connections: ReadonlyMap<string, ConnectionRow>;
  readonly accounts: ReadonlyMap<string, AccountRow>;
  readonly mailboxes: ReadonlyMap<string, MailboxRow>;
  /** Proposed, active and paused. */
  readonly standing: readonly StandingRow[];
  /** What is planned and not over. */
  readonly tasks: readonly TaskRow[];
  readonly sequences: readonly SequenceRow[];
  readonly budgets: readonly BudgetRow[];
  readonly decisions: readonly DecisionRow[];
  readonly prompt_sets: readonly PromptSetRow[];
  readonly sources: readonly SourceRow[];
  /** The connection of each `product_sources` row, by its id. */
  readonly listing_connections: ReadonlyMap<string, string>;
  /** Overdue running store experiments with a pending `stores.experiment_read` task. */
  readonly overdue_experiments: readonly OverdueExperimentRow[];
}
