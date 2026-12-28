/**
 * Sending in counts, for AdminAbuse: chapter 18b section 5.3 and chapter 23 section 18. Nothing here reads a
 * message or an address. Days are those of each organization's own time zone, as `mail_health` keeps them.
 */

import type { MailboxState } from '@superseo/api-contract/manifest/machines/mailbox';
import type {
  abuseFlagSchema,
  lineSchema,
  mailCountsSchema,
  mailVolumeSchema,
  outboundCountsSchema,
  platformStopStateSchema,
  sendingHealthSchema,
} from '@superseo/api-contract/ops/admin/abuse';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';
import type { SendingLevels } from './levels.ts';

export type MailCounts = z.infer<typeof mailCountsSchema>;
export type OutboundCounts = z.infer<typeof outboundCountsSchema>;
export type Line = z.infer<typeof lineSchema>;
export type MailVolume = z.infer<typeof mailVolumeSchema>;
export type PlatformStop = Omit<z.infer<typeof platformStopStateSchema>, 'at'> & { at: Date };
export type Flag = Omit<z.infer<typeof abuseFlagSchema>, 'raised_at' | 'resolved_at'> & {
  raised_at: Date;
  resolved_at: Date | null;
};
export type SendingHealth = Omit<z.infer<typeof sendingHealthSchema>, 'sending_stopped' | 'suspended'> & {
  sending_stopped: PlatformStop | null;
  suspended: PlatformStop | null;
};

export interface HealthRow {
  readonly org_id: string;
  readonly mailbox_id: string;
  readonly day: string;
  readonly sent: number;
  readonly hard_bounces: number;
  readonly soft_bounces: number;
  readonly policy_blocks: number;
  readonly complaints: number;
  readonly unsubscribes: number;
  readonly self_pauses: number;
  /** As a share of 1. */
  readonly google_spam_rate: string | null;
}

export interface OrgFacts {
  readonly id: string;
  readonly name: string;
  readonly plan: string;
  readonly time_zone: string;
  /** The day it is there now. */
  readonly today: string;
}

export interface MailboxFacts {
  readonly id: string;
  readonly org_id: string;
  readonly label: string;
  readonly state: MailboxState;
  readonly state_changed_at: Date;
  readonly created_at: Date;
  readonly cap_today: number;
  readonly cap_ceiling: number;
  readonly checked_at: Date | null;
}

export interface Waiting {
  readonly sequences: number;
  readonly messages: number;
  readonly paused_sequences: number;
  readonly paused_messages: number;
}

/** The first of `days` days that end with `day`. */
export function firstDay(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - (days - 1));
  return at.toISOString().slice(0, 10);
}

const shareOf = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

export const emptyOutbound = (): OutboundCounts => ({
  email: 0,
  api: 0,
  pull_request: 0,
  browser: 0,
  by_hand: 0,
});

type Count = 'sent' | 'hard_bounces' | 'soft_bounces' | 'policy_blocks' | 'complaints' | 'unsubscribes';
export const sumOf = <Key extends Count | 'self_pauses'>(
  rows: readonly Readonly<Record<Key, number>>[],
  key: Key,
): number => rows.reduce((total, row) => total + row[key], 0);

export function countsOf(rows: readonly Pick<HealthRow, Count>[]): MailCounts {
  const sent = sumOf(rows, 'sent');
  const hard = sumOf(rows, 'hard_bounces');
  const complaints = sumOf(rows, 'complaints');
  return {
    sent,
    hard_bounces: hard,
    soft_bounces: sumOf(rows, 'soft_bounces'),
    policy_blocks: sumOf(rows, 'policy_blocks'),
    complaints,
    unsubscribes: sumOf(rows, 'unsubscribes'),
    hard_bounce_share: shareOf(hard, sent),
    complaint_share: shareOf(complaints, sent),
  };
}

export const between = <Row extends { readonly day: string }>(
  rows: readonly Row[],
  first: string,
  last: string,
): Row[] => rows.filter(({ day }) => day >= first && day <= last);

/** How many days back the lines look, whatever span was asked for. */
export const longestLine = (levels: SendingLevels): number =>
  Math.max(
    2,
    levels.hard_bounce.pause_in_days.days,
    levels.hard_bounce.rate_days,
    levels.complaint.mailbox_in_days.days,
    levels.self_pauses.days,
  );

/** One mailbox against every line, by the same counts as `mailboxLevel` of the guardrails. */
export function linesOf(rows: readonly HealthRow[], today: string, levels: SendingLevels): Line[] {
  const { hard_bounce, policy_block, complaint, google_spam_rate_percent: google } = levels;
  const over = (days: number) => between(rows, firstDay(today, days), today);
  const line = (
    key: Line['key'],
    days: number,
    unit: Line['unit'],
    value: number | null,
    at: { warns?: number; pauses: number },
    passes = (counted: number) => counted >= at.pauses,
  ): Line => ({
    key,
    days,
    unit,
    value,
    warns_at: at.warns ?? null,
    pauses_at: at.pauses,
    state:
      value !== null && passes(value)
        ? 'passed'
        : value !== null && at.warns !== undefined && value >= at.warns
          ? 'warning'
          : 'under',
  });
  const week = over(hard_bounce.rate_days);
  const sent = sumOf(week, 'sent');
  const enough = sent > 0 && sent >= hard_bounce.rate_sent_least;
  // Google's rate comes a day late, so the newest of two days counts.
  const reported = over(2)
    .filter((row) => row.google_spam_rate !== null)
    .sort((a, b) => b.day.localeCompare(a.day))[0]?.google_spam_rate;
  return [
    line('hard_bounces_day', 1, 'count', sumOf(over(1), 'hard_bounces'), {
      warns: hard_bounce.warn_in_day,
      pauses: hard_bounce.pause_in_day,
    }),
    line(
      'hard_bounces_days',
      hard_bounce.pause_in_days.days,
      'count',
      sumOf(over(hard_bounce.pause_in_days.days), 'hard_bounces'),
      { pauses: hard_bounce.pause_in_days.count },
    ),
    line(
      'hard_bounce_rate',
      hard_bounce.rate_days,
      'percent',
      enough ? (sumOf(week, 'hard_bounces') / sent) * 100 : null,
      { pauses: hard_bounce.pause_rate_percent_over },
      (rate) => rate > hard_bounce.pause_rate_percent_over,
    ),
    line('policy_blocks_day', 1, 'count', sumOf(over(1), 'policy_blocks'), {
      pauses: policy_block.pause_count,
    }),
    line(
      'complaints_days',
      complaint.mailbox_in_days.days,
      'count',
      sumOf(over(complaint.mailbox_in_days.days), 'complaints'),
      { pauses: complaint.mailbox_in_days.count },
    ),
    line(
      'google_spam_rate',
      2,
      'percent',
      reported == null ? null : Number((Number(reported) * 100).toFixed(4)),
      { warns: google.warn, pauses: google.pause },
    ),
  ];
}

/** What one mailbox sent in a day, over the days from `first` on, against its cap and the limit of the plan. */
export function volumeOf(
  rows: readonly Pick<HealthRow, 'day' | 'sent'>[],
  mailbox: Pick<MailboxFacts, 'cap_today'>,
  { first, today, plan_limit }: { first: string; today: string; plan_limit: number | null },
): MailVolume {
  const { cap_today } = mailbox;
  const sent_today = sumOf(between(rows, today, today), 'sent');
  const most_in_a_day = Math.max(0, ...between(rows, first, today).map(({ sent }) => sent));
  const most = Math.min(cap_today, plan_limit ?? cap_today);
  const passed = sent_today > most || (plan_limit !== null && most_in_a_day > plan_limit);
  const state = passed ? 'passed' : sent_today > 0 && sent_today === most ? 'reached' : 'under';
  return { sent_today, cap_today, most_in_a_day, plan_limit, state };
}

/** The one that passed what holds it, or has the least left of today. */
function nearestVolume(mailboxes: readonly { id: string; label: string; volume: MailVolume }[]) {
  const near = ({ state, sent_today, cap_today, plan_limit }: MailVolume): number =>
    (state === 'passed' ? 1_000 : 0) +
    (sent_today === 0 ? 0 : sent_today / Math.max(1, Math.min(cap_today, plan_limit ?? cap_today)));
  const [first, ...others] = mailboxes;
  if (first === undefined) return null;
  const { id, label, volume } = others.reduce((a, b) => (near(b.volume) > near(a.volume) ? b : a), first);
  return { ...volume, mailbox: { id, label } };
}

/** For each line the mailbox that is nearest to it. */
function nearest(mailboxes: readonly { id: string; label: string; lines: readonly Line[] }[]) {
  const near = (line: Line | undefined) =>
    line == null || line.value === null ? -1 : line.value / Math.max(line.pauses_at, Number.EPSILON);
  const [first] = mailboxes;
  if (first === undefined) return [];
  return first.lines.flatMap((_, place) => {
    const top = mailboxes.reduce((a, b) => (near(b.lines[place]) > near(a.lines[place]) ? b : a));
    const line = top.lines[place];
    return line === undefined ? [] : [{ ...line, mailbox: { id: top.id, label: top.label } }];
  });
}

const ids = (values: readonly string[]): RawBuilder<unknown> => sql`${[...values]}::uuid[]`;

export async function readHealthRows(
  ctx: ReadContext,
  orgIds: readonly string[],
  days: number,
): Promise<HealthRow[]> {
  const { rows } = await sql<HealthRow>`
    select h.org_id, h.mailbox_id, to_char(h.day, 'YYYY-MM-DD') as day, h.sent, h.hard_bounces, h.soft_bounces,
      h.policy_blocks, h.complaints, h.unsubscribes, h.self_pauses, h.google_spam_rate::text as google_spam_rate
    from mail_health h join organizations o on o.id = h.org_id
    where h.org_id = any (${ids(orgIds)})
      and h.day > (${ctx.now}::timestamptz at time zone o.time_zone)::date - ${days}::int
      and h.day <= (${ctx.now}::timestamptz at time zone o.time_zone)::date
    order by h.day`.execute(ctx.trx);
  return rows;
}

/** Those that are not removed, by their labels. */
export async function readMailboxes(ctx: ReadContext, orgIds: readonly string[]): Promise<MailboxFacts[]> {
  const { rows } = await sql<MailboxFacts>`
    select m.id, m.org_id, l.label, m.state, m.state_changed_at, m.created_at, m.cap_today, m.cap_ceiling,
      m.checked_at
    from mailboxes m join app.mailbox_labels(${ids(orgIds)}) l on l.mailbox_id = m.id
    where m.org_id = any (${ids(orgIds)}) and m.state <> 'removed'
    order by l.label, m.id`.execute(ctx.trx);
  return rows;
}

/** The labels of every mailbox, removed ones included. */
export async function mailboxLabels(
  ctx: ReadContext,
  orgIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const { rows } = await sql<{ mailbox_id: string; label: string }>`
    select mailbox_id, label from app.mailbox_labels(${ids(orgIds)})`.execute(ctx.trx);
  return new Map(rows.map(({ mailbox_id, label }) => [mailbox_id, label]));
}

/** What waits to be sent, by mailbox. */
export async function readWaiting(
  ctx: ReadContext,
  orgIds: readonly string[],
): Promise<ReadonlyMap<string, Waiting>> {
  const { rows } = await sql<Record<keyof Waiting | 'mailbox_id', string>>`
    select mailbox_id, sequences, messages, paused_sequences, paused_messages
    from app.waiting_mail(${ids(orgIds)})`.execute(ctx.trx);
  return new Map(
    rows.map((row) => [
      row.mailbox_id,
      {
        sequences: Number(row.sequences),
        messages: Number(row.messages),
        paused_sequences: Number(row.paused_sequences),
        paused_messages: Number(row.paused_messages),
      },
    ]),
  );
}

/** The stops that the platform set for these organizations: all sending, everything, or one mailbox. */
export async function readStops(ctx: ReadContext, orgIds: readonly string[]) {
  // An empty `in ()` is no SQL: with no organization to ask about, nothing is stopped.
  const rows =
    orgIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('feature_switches')
          .select(['key', 'org_id', 'mailbox_id', 'reason', 'set_by', 'set_at'])
          .where('is_on', '=', true)
          .where('org_id', 'in', [...orgIds])
          .where('key', 'in', ['abuse.sending_suspend', 'abuse.suspend', 'abuse.mailbox_suspend'])
          .execute();
  const staff = await staffNames(
    ctx,
    rows.map((row) => row.set_by),
  );
  const find = (key: string, orgId: string, mailboxId: string | null): PlatformStop | null => {
    const row = rows.find((one) => one.key === key && one.org_id === orgId && one.mailbox_id === mailboxId);
    if (row === undefined) return null;
    return {
      at: row.set_at,
      reason: row.reason,
      by: row.set_by === null ? null : (staff.get(row.set_by) ?? null),
    };
  };
  return {
    sending: (orgId: string) => find('abuse.sending_suspend', orgId, null),
    everything: (orgId: string) => find('abuse.suspend', orgId, null),
    mailbox: (orgId: string, mailboxId: string) => find('abuse.mailbox_suspend', orgId, mailboxId),
  };
}
export type Stops = Awaited<ReturnType<typeof readStops>>;

/** The emails of a mailbox that a stop holds: all of them while it may not send, else those of paused sequences. */
export function heldBy(mailbox: MailboxFacts, waiting: Waiting | undefined, stops: Stops) {
  if (waiting === undefined) return { sequences: 0, messages: 0 };
  const stopped =
    (mailbox.state !== 'ramping' && mailbox.state !== 'sending') ||
    stops.sending(mailbox.org_id) !== null ||
    stops.everything(mailbox.org_id) !== null ||
    stops.mailbox(mailbox.org_id, mailbox.id) !== null;
  return stopped
    ? { sequences: waiting.sequences, messages: waiting.messages }
    : { sequences: waiting.paused_sequences, messages: waiting.paused_messages };
}

/** The other ways out than email, over `days` days. */
export async function readOutbound(
  ctx: ReadContext,
  orgs: readonly OrgFacts[],
  days: number,
): Promise<ReadonlyMap<string, OutboundCounts>> {
  const found = new Map(orgs.map(({ id }) => [id, emptyOutbound()]));
  // The function takes one span of days, and it is not the same day everywhere.
  for (const today of new Set(orgs.map((org) => org.today))) {
    const there = orgs.filter((org) => org.today === today).map(({ id }) => id);
    const { rows } = await sql<{
      org_id: string;
      route: Exclude<keyof OutboundCounts, 'email'>;
      sent: string;
    }>`
      select org_id, route, sent from app.outbound_counts(${ids(there)}, ${firstDay(today, days)}::date,
        ${today}::date)`.execute(ctx.trx);
    for (const { org_id, route, sent } of rows) {
      const counts = found.get(org_id);
      if (counts !== undefined) counts[route] = Number(sent);
    }
  }
  return found;
}

export function showHealth(given: {
  readonly org: OrgFacts;
  readonly rows: readonly HealthRow[];
  readonly mailboxes: readonly MailboxFacts[];
  readonly outbound: OutboundCounts;
  readonly stops: Stops;
  readonly levels: SendingLevels;
  readonly days: number;
  /** `emails_a_day` in force for the organization. */
  readonly planLimit: number | null;
}): SendingHealth {
  const { org, mailboxes, stops, levels, days } = given;
  const rows = given.rows.filter((row) => row.org_id === org.id);
  const mine = mailboxes.filter((mailbox) => mailbox.org_id === org.id);
  const first = firstDay(org.today, days);
  const counts = countsOf(between(rows, first, org.today));
  const sending_stopped = stops.sending(org.id);
  const suspended = stops.everything(org.id);
  const stopped = mine.filter((mailbox) => stops.mailbox(org.id, mailbox.id) !== null);
  return {
    org_id: org.id,
    org_name: org.name,
    plan: org.plan,
    counts,
    outbound: { ...given.outbound, email: counts.sent },
    against: nearest(
      mine.map(({ id, label }) => ({
        id,
        label,
        lines: linesOf(
          rows.filter((row) => row.mailbox_id === id),
          org.today,
          levels,
        ),
      })),
    ),
    volume: nearestVolume(
      mine.map((mailbox) => ({
        ...mailbox,
        volume: volumeOf(
          rows.filter((row) => row.mailbox_id === mailbox.id),
          mailbox,
          { first, today: org.today, plan_limit: given.planLimit },
        ),
      })),
    ),
    mailboxes: {
      all: mine.length,
      sending:
        sending_stopped !== null || suspended !== null
          ? 0
          : mine.filter(
              (mailbox) =>
                (mailbox.state === 'ramping' || mailbox.state === 'sending') && !stopped.includes(mailbox),
            ).length,
      paused_itself: mine.filter(({ state }) => state === 'paused_itself').length,
      stopped_by_platform: stopped.length,
    },
    sending_stopped,
    suspended,
  };
}
