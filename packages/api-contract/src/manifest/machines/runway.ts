/**
 * "Runs alone until": until when the planned outward work can go on if no person does anything. Chapter 21
 * section 28, with chapter 28 section 6. The job `runway.compute` writes it and changes no state of any other
 * record. The word "runway" is never on a screen.
 */
import { z } from 'zod';
import type { EventName } from '../events.ts';
import { timer } from '../timers.ts';

interface StreamStopEntry {
  key: string;
  what: string;
  read_from: string;
  source: string;
}

/** What can stop a stream: one kind of planned outward work of one product in one place. Its date is the earliest. */
export const streamStops = [
  {
    key: 'standing_approval_ends',
    what: 'The end of the standing approval it runs under',
    read_from: '`standing_approvals.ends_at` of the active one that its planned items need',
    source: '21 §28',
  },
  {
    key: 'approvals_run_out',
    what: 'The day its planned items run out of approvals: items outside every standing approval, or the last email of an approved sequence',
    read_from:
      'The tasks of the next days whose release would answer `pending_approval` (21 §4, 21 §8.1), and the last planned send of a sequence that is Running (21 §12)',
    source: '21 §28',
  },
  {
    key: 'budget_runs_out',
    what: 'The day its budget runs out',
    read_from:
      "The product's budget against the stream's planned spend, and its standing approval's `budget_cents` against its `spent_cents`",
    source: '21 §28',
  },
  {
    key: 'sign_in_lapses',
    what: 'The day a connection or a sign-in it needs will lapse',
    read_from:
      'Connections whose consent ends (21 §16), and accounts whose sign-in will lapse with no code source the platform may use (21 §14)',
    source: '21 §28',
  },
  {
    key: 'decision_waits',
    what: 'A decision that will keep waiting and blocks it',
    read_from: 'Records whose `default_action` is `wait` and that its planned tasks depend on (21 §26)',
    source: '21 §28',
  },
] as const satisfies readonly StreamStopEntry[];

export const streamStopSchema = z.enum(streamStops.map((stop) => stop.key));
export type StreamStop = z.infer<typeof streamStopSchema>;

/** Why a stream has already stopped. It then has no date, and is listed with who it waits for. */
export const streamStopped = [
  { key: 'standing_approval_paused', what: 'Its standing approval is `paused`', source: '21 §28, 21 §8.1' },
  {
    key: 'mailbox_paused',
    what: 'Its mailbox is `paused_itself` or `paused`',
    source: '21 §28, 21 §13',
  },
  { key: 'outbound_paused', what: 'All outbound work is paused', source: '21 §28' },
  { key: 'product_paused', what: 'Its product is paused', source: '18a §8.1' },
  { key: 'sequence_paused', what: 'Its sequence is paused', source: '18a §8.1, 21 §12' },
  { key: 'waits_for_yes', what: 'All its items wait for a person’s approval', source: '18a §8.1, 21 §8' },
  { key: 'handoff_waits', what: 'The platform gave a step in a browser to a person', source: '18a §8.1' },
  { key: 'connection_lost', what: 'A connection it needs is missing or lost', source: '18a §8.1, 21 §16' },
  { key: 'connection_paused', what: 'A connection it needs is paused', source: '21 §16' },
  { key: 'sign_in_lost', what: 'The account it posts from is signed out', source: '18a §8.1, 21 §14' },
  { key: 'account_paused', what: 'The account it posts from is paused', source: '21 §14' },
  { key: 'place_paused', what: 'The place is paused for the organization', source: '13 §5' },
  { key: 'place_unverified', what: 'The rules of the place are not verified', source: '13 §5, 23 §8' },
  { key: 'budget_spent', what: 'Its budget is spent', source: '21 §28, 22 §16.7' },
  { key: 'decision_waits', what: 'A decision that never has a default blocks it', source: '21 §28, 21 §26' },
] as const satisfies readonly Omit<StreamStopEntry, 'read_from'>[];

/** The fields that `runway.compute` writes. `queue.runway_get` returns them. */
export const runwayFields = [
  {
    field: 'products.streams',
    holds:
      'For each stream its kind of work and place, its date or that it has stopped, why, and who it waits for',
    source: '21 §28, 27 §19',
  },
  {
    field: 'products.runs_alone_until',
    holds: 'The earliest date among its running streams. Empty for a product with no running stream',
    source: '21 §28, 27 §19',
  },
  { field: 'products.first_stop_at', holds: 'The same day as `runs_alone_until`', source: '21 §28, 27 §19' },
  {
    field: 'products.first_stop',
    holds: 'The stream, why it stops and what a person can do now to move it',
    source: '21 §28, 27 §19',
  },
  {
    field: 'organizations.runs_alone_until',
    holds: "The latest of its products' dates: the day from which every product has something stopped",
    source: '21 §28, 27 §19',
  },
  {
    field: 'organizations.first_stop_at',
    holds: 'The earliest date among all its products',
    source: '21 §28, 27 §19',
  },
  {
    field: 'organizations.first_stop',
    holds: 'What stops then, and the one thing a person can do to move it',
    source: '21 §28, 27 §19',
  },
] as const satisfies readonly { field: string; holds: string; source: string }[];

export const runwayEvents = ['runway.low'] as const satisfies readonly EventName[];

export const runwayTimers = [timer('runway_compute'), timer('runway_low')] as const;

/** Kept for each product and for the organization. */
export const runwayMetric = 'ops.runway_days';
