/** Reading mailboxes for the screen Mailboxes. Chapter 14 section 4, 18a section 11.7. */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import type { MailboxState } from '@superseo/api-contract/manifest/machines/mailbox';
import type { SequenceState } from '@superseo/api-contract/manifest/machines/sequence';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  mailboxPauseSchema,
  mailboxSchema,
  default as outreachContracts,
} from '@superseo/api-contract/ops/main/outreach';
import type { Mailboxes } from '@superseo/db';
import {
  afterSelfPause,
  afterWeek,
  ceilingRefused,
  mailboxLevel,
  type PauseCause,
  type Ramp,
  resumeRefused,
  wallClock,
} from '@superseo/guardrails/sending';
import { sendingHoursShape } from '@superseo/guardrails/shapes';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { between, firstDay, type HealthRow, type Line, linesOf, sumOf } from '../controls/health.ts';
import { readSendingLevels } from '../controls/levels.ts';
import { deskOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { optOutHostOf } from './messages.ts';
import { optOutRecord } from './opt-out-host.ts';
import { checksOf, failingOf, pausesOf, type StoredPause } from './shapes.ts';

export type MailboxRow = Selectable<Mailboxes>;
export type ShownMailbox = Wire<z.output<typeof mailboxSchema>>;
type DetailSchema = (typeof outreachContracts.operations)['outreach.mailbox_get']['output'];
export type MailboxDetail = Wire<z.output<DetailSchema>>;
type ShownPause = Wire<z.output<typeof mailboxPauseSchema>>;
type Named = Awaited<ReturnType<typeof actorsOf>>;
type DayRow = HealthRow & {
  readonly planned: number;
  readonly replies_from_people: number;
  readonly cap: number | null;
};

const dayMs = 86_400_000;

/** A change locks the row. One that was removed is still there to be read, and takes no change. */
export async function findMailbox(ctx: ReadContext, id: string, lock = false): Promise<MailboxRow> {
  let query = ctx.trx
    .selectFrom('mailboxes')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('mailbox');
  return row;
}

export const rampOf = (row: MailboxRow): Ramp => ({
  ramp_step: row.ramp_step,
  cap_today: row.cap_today,
  cap_ceiling: row.cap_ceiling,
  clean_weeks_at_ceiling: row.clean_weeks_at_ceiling,
});

/** Where a mailbox goes when a person takes its pause off, and with which cap (21 section 13 rows 7 and 8). */
export function afterResume(row: MailboxRow): { readonly to: 'ramping' | 'sending'; readonly ramp: Ramp } {
  const held = rampOf(row);
  if (row.state === 'paused_itself') return { to: 'ramping', ramp: afterSelfPause(held) };
  if (row.state_before === 'ramping' || row.state_before === 'sending') {
    return { to: row.state_before, ramp: held };
  }
  // Its access was lost while it was paused, and what it did before that is gone. The cap still tells.
  return { to: held.cap_today >= held.cap_ceiling ? 'sending' : 'ramping', ramp: held };
}

/** The platform's hold over one mailbox: a row of the switches and no state (21 section 13). */
async function readHolds(ctx: ReadContext): Promise<ReadonlyMap<string, Date>> {
  const rows = await ctx.trx
    .selectFrom('feature_switches')
    .select(['mailbox_id', 'set_at'])
    .where('org_id', '=', ctx.orgId)
    .where('key', '=', 'abuse.mailbox_suspend')
    .where('is_on', '=', true)
    .execute();
  return new Map(
    rows.flatMap(({ mailbox_id, set_at }) => (mailbox_id === null ? [] : [[mailbox_id, set_at]])),
  );
}

export const mailboxPlatformHold = async (ctx: ReadContext, id: string): Promise<boolean> =>
  (await readHolds(ctx)).has(id);

async function readHealth(ctx: ReadContext, mailboxIds: readonly string[], from: string): Promise<DayRow[]> {
  const { rows } = await sql<DayRow>`
    select org_id, mailbox_id, to_char(day, 'YYYY-MM-DD') as day, planned, sent, hard_bounces, soft_bounces,
      policy_blocks, complaints, unsubscribes, replies_from_people, cap,
      google_spam_rate::text as google_spam_rate
    from mail_health
    where org_id = ${ctx.orgId} and mailbox_id = any (${[...mailboxIds]}::uuid[]) and day >= ${from}::date
    order by day`.execute(ctx.trx);
  return rows;
}

const words = (line: Line): string => {
  const { key, days, value, pauses_at } = line;
  const span = days === 1 ? 'today' : `in ${days} days`;
  switch (key) {
    case 'hard_bounces_day':
    case 'hard_bounces_days':
      return `${value} hard bounces ${span}, and it pauses itself at ${pauses_at}.`;
    case 'hard_bounce_rate':
      return `${value?.toFixed(1)}% of the messages ${span} bounced, and it pauses itself over ${pauses_at}%.`;
    case 'policy_blocks_day':
      return `${value} messages refused as unwanted or unsigned today.`;
    case 'complaints_days':
      return `${value} complaints ${span}, and it pauses itself at ${pauses_at}.`;
    case 'google_spam_rate':
      return `Google reports a spam rate of ${value}%, and it pauses itself at ${pauses_at}%.`;
  }
};

const working: readonly string[] = ['ramping', 'sending'];

/** What holds as long as it lasts: a failing check, lost access, silence. A person cannot lift these. */
export async function standingCauses(ctx: ReadContext, row: MailboxRow): Promise<readonly PauseCause[]> {
  const connection =
    row.connection_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('connections')
          .select('state')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', row.connection_id)
          .executeTakeFirst();
  return causesOf(ctx.now, row, connection?.state ?? 'removed', await readSendingLevels(ctx));
}

const causesOf = (
  now: Date,
  row: MailboxRow,
  connection: string,
  counts: Awaited<ReturnType<typeof readSendingLevels>>,
): readonly PauseCause[] => {
  const limitPause = pausesOf(row.pause_history).findLast(({ signal }) => signal === 'provider_limit');
  return mailboxLevel({
    now,
    today: now.toISOString().slice(0, 10),
    arrived: null,
    health: [],
    failing_checks: failingOf(checksOf(row.checks)),
    has_access: connection !== 'lost' && connection !== 'removed',
    provider_limit_at: limitPause === undefined ? null : new Date(limitPause.at),
    last_synced_at: row.last_synced_at,
    counts: { ...counts, source: '23 §18' },
  }).causes;
};

/** What all of the rows need, read once. */
async function readAround(ctx: ReadContext, rows: readonly MailboxRow[], days: number) {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const today = wallClock(ctx.now, time_zone).day;
  const connections = await ctx.trx
    .selectFrom('connections')
    .select(['id', 'provider', 'state', 'connected_at', 'access_ends_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [ctx.orgId, ...rows.flatMap(({ connection_id }) => connection_id ?? [])])
    .execute();
  return {
    time_zone,
    today,
    connections: new Map(connections.map((row) => [row.id, row])),
    levels: await readSendingLevels(ctx),
    holds: await readHolds(ctx),
    health: await readHealth(
      ctx,
      rows.map(({ id }) => id),
      firstDay(today, days),
    ),
  };
}
type Around = Awaited<ReturnType<typeof readAround>>;

const linesFor = (row: MailboxRow, { health, today, levels }: Around): Line[] =>
  linesOf(
    health.filter(({ mailbox_id }) => mailbox_id === row.id),
    today,
    levels,
  );

function healthOf(ctx: ReadContext, row: MailboxRow, around: Around): ShownMailbox['health'] {
  const hold = around.holds.get(row.id);
  if (hold !== undefined) return { level: 'stopped', causes: ['The platform stopped this mailbox.'] };
  if (row.state === 'connecting') {
    return { level: 'warning', causes: row.state_reason === null ? [] : [row.state_reason] };
  }
  if (!working.includes(row.state)) {
    return { level: 'stopped', causes: row.state_reason === null ? [] : [row.state_reason] };
  }
  const connection = around.connections.get(row.connection_id ?? '')?.state ?? 'removed';
  const causes = [
    ...causesOf(ctx.now, row, connection, around.levels).map((cause) => cause.words),
    // A person who started it again has looked at what passed the line, so here it only warns.
    ...linesFor(row, around)
      .filter(({ state }) => state !== 'under')
      .map(words),
  ];
  return { level: causes.length === 0 ? 'good' : 'warning', causes };
}

function showOne(ctx: ReadContext, row: MailboxRow, around: Around, named: Named): ShownMailbox {
  const connection = around.connections.get(row.connection_id ?? '');
  const mine = around.health.filter(({ mailbox_id }) => mailbox_id === row.id);
  const month = between(mine, firstDay(around.today, 28), around.today);
  const today = mine.find(({ day }) => day === around.today);
  const sent = sumOf(month, 'sent');
  const hard_bounces = sumOf(month, 'hard_bounces');
  const hold = around.holds.get(row.id);
  return {
    id: row.id,
    connection_id: row.connection_id,
    provider: connection?.provider ?? null,
    address: row.address,
    domain: row.domain,
    is_free_address: row.is_free_address,
    sender_name: row.sender_name,
    owner: named({ by: row.owner_member_id }),
    connected_at: connection?.connected_at ?? null,
    access_ends_at: connection?.access_ends_at ?? null,
    state: row.state as MailboxState,
    state_reason: row.state_reason,
    state_since: row.state_changed_at,
    platform_hold: hold === undefined ? null : { since: hold },
    cap: { today: row.cap_today, ceiling: row.cap_ceiling, ramp_step: row.ramp_step },
    sending_hours: sendingHoursShape.parse(row.sending_hours),
    header_unsubscribe: row.header_unsubscribe,
    today: { day: around.today, planned: today?.planned ?? 0, sent: today?.sent ?? 0 },
    last_28_days: {
      sent,
      hard_bounces,
      hard_bounce_percent: sent === 0 ? null : (hard_bounces / sent) * 100,
      complaints: sumOf(month, 'complaints'),
      unsubscribes: sumOf(month, 'unsubscribes'),
      replies: month.reduce((total, { replies_from_people }) => total + replies_from_people, 0),
    },
    health: healthOf(ctx, row, around),
    checked_at: row.checked_at,
    failing_checks: failingOf(checksOf(row.checks)),
    last_synced_at: row.last_synced_at,
  };
}

/** The levels look back 30 days, and what the platform sets may look further. */
const daysShown = 92;

export async function showMailboxes(ctx: ReadContext, rows: readonly MailboxRow[]): Promise<ShownMailbox[]> {
  if (rows.length === 0) return [];
  const around = await readAround(ctx, rows, daysShown);
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.owner_member_id })),
  );
  return rows.map((row) => showOne(ctx, row, around, named));
}

export async function showMailbox(ctx: ReadContext, id: string): Promise<ShownMailbox> {
  const [shown] = await showMailboxes(ctx, [await findMailbox(ctx, id)]);
  if (shown === undefined) throw refuse.notFound('mailbox');
  return shown;
}

type Resumer = 'owner' | 'admin' | 'member';
const resumers: ReadonlySet<string> = new Set<Resumer>(['owner', 'admin', 'member']);

/** Why this caller may not start it again, or null. */
export async function resumeProblem(ctx: ReadContext, row: MailboxRow): Promise<string | null> {
  const { caller } = ctx;
  const person = caller.kind === 'person' ? caller : null;
  if (person !== null && !resumers.has(person.role ?? ''))
    return 'A member of the organization starts it again.';
  return resumeRefused({
    now: ctx.now,
    caller: {
      is_person_in_app: person !== null,
      member_id: person?.membershipId ?? null,
      role: (person?.role ?? null) as Resumer | null,
    },
    mailbox: {
      owner_member_id: row.owner_member_id,
      paused_itself: row.state === 'paused_itself',
      resume_not_before: row.resume_not_before,
      held_by_platform: (await readHolds(ctx)).has(row.id),
      causes: await standingCauses(ctx, row),
    },
  });
}

const pausedBy = (pause: StoredPause): ActorRef => ({ by: pause.by, via: pause.via_login_id });
const showPause = (pause: StoredPause, named: Named): ShownPause => ({
  at: new Date(pause.at),
  by_itself: pause.signal !== null,
  by: named(pausedBy(pause)),
  signal: pause.signal as ShownPause['signal'],
  why: pause.why,
  message_ids: pause.message_ids,
  people_held: pause.people_held,
  cap_before: pause.cap_before,
  resumed:
    pause.resumed_at === null
      ? null
      : {
          by: named({ by: pause.resumed_by }),
          at: new Date(pause.resumed_at),
          cap_after: pause.cap_after ?? pause.cap_before,
        },
});

/** The step of the ramp after this one, and the day it comes on when the week stays clean. */
function nextStep(row: MailboxRow, zone: string): MailboxDetail['ramp']['next'] {
  if (!working.includes(row.state)) return null;
  const { cap_today } = afterWeek(rampOf(row), { sent: 1, paused_itself: false });
  if (cap_today <= row.cap_today) return null;
  const { ramp_week_started_at: from } = row;
  return {
    cap: cap_today,
    on: from === null ? null : wallClock(new Date(from.getTime() + 7 * dayMs), zone).day,
  };
}

const longestSeries = 400;

/** One mailbox, whole: `outreach.mailbox_get`. A sequence of a product that the caller may not see is left out. */
export async function mailboxDetail(ctx: ReadContext, row: MailboxRow): Promise<MailboxDetail> {
  const around = await readAround(ctx, [row], longestSeries);
  const pauses = pausesOf(row.pause_history).reverse();
  const named = await actorsOf(ctx, [
    { by: row.owner_member_id },
    ...pauses.flatMap((pause) => [pausedBy(pause), { by: pause.resumed_by }]),
  ]);
  const sequences = await ctx.trx
    .selectFrom('sequences')
    .select(['id', 'name', 'state', 'cap_per_day', 'not_before', 'not_after'])
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', '=', row.id)
    .where('state', 'not in', ['finished', 'stopped'])
    .$if(ctx.productId !== null, (query) => query.where('product_id', '=', ctx.productId ?? ''))
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const ramp = rampOf(row);
  const higher = ceilingRefused(ramp, emailPacing.ceiling_most);
  const isPaused = row.state === 'paused' || row.state === 'paused_itself';
  const why_not = isPaused ? await resumeProblem(ctx, row) : null;
  let sendAsAliases: NonNullable<MailboxDetail['send_as_aliases']> = [];
  if (row.connection_id !== null) {
    const conn = await ctx.trx
      .selectFrom('connections')
      .select('granted_resources')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.connection_id)
      .executeTakeFirst();
    const orgBoxes = await ctx.trx
      .selectFrom('mailboxes')
      .select('address')
      .where('org_id', '=', ctx.orgId)
      .where('state', '<>', 'removed')
      .execute();
    const activeAddrs = new Set(orgBoxes.map((b) => b.address.toLowerCase()));
    const rawGranted = Array.isArray(conn?.granted_resources)
      ? (conn.granted_resources as readonly { ref?: unknown; name?: unknown; kind?: unknown }[])
      : [];
    sendAsAliases = rawGranted
      .filter((one) => one.kind === 'mailbox' && typeof one.ref === 'string' && one.ref.includes('@'))
      .map((one) => {
        const addr = String(one.ref).toLowerCase();
        const rawName = typeof one.name === 'string' ? one.name : '';
        const nameMatch = /^(.*?)\s*<[^>]+>$/.exec(rawName.trim());
        const displayName = nameMatch !== null ? (nameMatch[1] ?? '').trim() : '';
        return {
          address: addr,
          display_name: displayName,
          is_primary: addr === row.address.toLowerCase(),
          is_connected: activeAddrs.has(addr),
        };
      });
  }
  return {
    ...showOne(ctx, row, around, named),
    checks: checksOf(row.checks),
    opt_out: {
      host: optOutHostOf(ctx, row.opt_out_host),
      is_own: row.opt_out_host !== null,
      record_to_add: row.opt_out_host === null ? optOutRecord(row, ctx.connectors.opt_out_host) : null,
    },
    ...(sendAsAliases.length > 0 ? { send_as_aliases: sendAsAliases } : {}),
    ramp: {
      started_at: row.ramp_started_at,
      steps: emailPacing.ramp,
      clean_weeks_at_ceiling: row.clean_weeks_at_ceiling,
      next: nextStep(row, around.time_zone),
      ceiling_may_be:
        higher === null ? emailPacing.ceiling_most : Math.max(row.cap_ceiling, emailPacing.ceiling_default),
      ceiling_why: higher,
    },
    levels: linesFor(row, around),
    days: around.health.map(({ day, cap, planned, sent, hard_bounces, complaints }) => ({
      day,
      cap,
      planned,
      sent,
      hard_bounces,
      complaints,
    })),
    pauses: pauses.map((pause) => showPause(pause, named)),
    sequences: sequences.map((sequence) => ({ ...sequence, state: sequence.state as SequenceState })),
    resume: isPaused
      ? {
          may_you: why_not === null,
          why_not,
          not_before: row.resume_not_before,
          cap_after: afterResume(row).ramp.cap_today,
        }
      : null,
  };
}

/** Checks as fresh as this were made just before the release. Each round of them sends one mail to the mailbox. */
const freshMs = 60 * 60_000;

/**
 * Has the mailbox looked at again just before a release: when it is asked for, and when the yes lets it go, which can
 * be days later. Chapter 14 section 4.2, chapter 21 section 13. The check waits in the queue of the mailbox, ahead of
 * what the release puts there, and a mailbox that fails it sends nothing.
 */
export async function checkMailboxAgain(
  ctx: WriteContext,
  mailbox: { readonly id: string; readonly checked_at: Date | null } | null,
): Promise<void> {
  if (mailbox === null) return;
  if (mailbox.checked_at !== null && ctx.now.getTime() - mailbox.checked_at.getTime() < freshMs) return;
  await ctx.enqueue({
    kind: 'mail.check_sending',
    payload: { mailbox_id: mailbox.id },
    key: `mail.check_sending:${mailbox.id}`,
    queue: `mailbox:${mailbox.id}`,
  });
}

/** The sequences of a mailbox in one state, by name. A caller who is bound to a product reads those of it alone. */
export async function sequencesOn(ctx: ReadContext, mailboxId: string, state: SequenceState) {
  let query = ctx.trx
    .selectFrom('sequences')
    .select(['id', 'name'])
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', '=', mailboxId)
    .where('state', '=', state);
  if (ctx.productId !== null) query = query.where('product_id', '=', ctx.productId);
  return query.orderBy('name').orderBy('id').execute();
}

/**
 * What a person approves of a sequence holds the sender's name and, where it has none of its own, the hours of the
 * mailbox. So a request that waits is withdrawn when they change: with the yes it would not be what it was.
 */
export async function withdrawRequestsOf(
  ctx: WriteContext,
  mailboxId: string,
  changed: { readonly name: boolean; readonly hours: boolean },
): Promise<void> {
  if (!changed.name && !changed.hours) return;
  let query = ctx.trx
    .selectFrom('sequences')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', '=', mailboxId)
    .where('state', 'in', ['draft', 'waiting_for_approval']);
  if (!changed.name) query = query.where('sending_hours', 'is', null);
  for (const { id } of await query.orderBy('id').execute()) {
    await cancelAbout(
      deskOf(ctx),
      { record: { kind: 'sequence', id } },
      { reason: 'The settings of its mailbox were changed' },
    );
  }
}
