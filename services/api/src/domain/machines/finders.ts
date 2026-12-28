/**
 * Every timer of an organization: how the records are found whose time has passed, and what is done then.
 * Chapter 21 sections 1 and 22, and `timers.ts` of the manifest.
 *
 * A finder's query gives each record that the timer runs on, with the time it falls due. The sweep keeps
 * those whose time has passed, locks each, asks the query again, and then does one of two things: it queues
 * the job that does the work, or it makes the change itself where the change is only the time that passed.
 */

import { queueOf } from '@superseo/agents/runs';
import { collectors } from '@superseo/api-contract/manifest/collectors';
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { isJobKind, type JobKind, job as jobEntry } from '@superseo/api-contract/manifest/jobs';
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { type TimerKey, timer } from '@superseo/api-contract/manifest/timers';
import type { PromptSetPayload } from '@superseo/api-contract/ops/main/sample';
import {
  type JobToQueue,
  type MachinePort,
  type MachineTable,
  orgFileKey,
  type PortCall,
} from '@superseo/api-contract/ports';
import { type JsonObject, json, planLimit, type Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { deliveryKey } from '../../hub/webhooks/schedule.ts';
import { firstRunnerPolicy, runnerPolicyKey } from '../fleet/policy.ts';
import { releaseWithRoom } from '../placements/over-pace.ts';
import { actOf, deskFor, follow } from '../release/desk.ts';
import { payloadHash } from '../release/payload.ts';
import { type ApprovalRow, insertRequest, recordsReturn, recordsWait, storedItem } from '../release/rows.ts';
import { giveUpReading, readingKey } from '../release/step.ts';
import { addDays } from '../release/zone.ts';
import { countNeverChecked } from '../releases/misses.ts';
import { pathsAtOtherBar } from '../sources/entry-bars.ts';
import { holdFollowers } from '../tasks_drafts/let-go.ts';
import { openStates } from '../tasks_drafts/tasks.ts';
import { routeInForce } from '../venues/override.ts';
import { type decisionKinds, decisionRecords } from './decision-records.ts';
import { waits } from './default-for.ts';
import { coversSends } from './guards.ts';
import { raiseTask, unblocking } from './raise-task.ts';
import { type ConnectionUse, connectionProduct, connectionUse, reconnectKind } from './reconnect.ts';
import { kindOf } from './registry.ts';
import { dayOf, nextPlacementCheck } from './side-fields.ts';

/** The times that a query compares with. The days and hours are those of the organization. */
export interface When {
  readonly orgId: string;
  readonly now: Date;
  /** The time of the sweep before this one: a time of day is due when it lies after it. */
  readonly since: Date;
  readonly zone: string;
  /** Zones that a person of the organization set and that the database or the program does not know. */
  readonly unknownZones: readonly string[];
  /** YYYY-MM-DD in the organization's time zone. */
  readonly today: string;
  /** The last 06:00, when the daily queue turn is made, and the next. */
  readonly turn: Date;
  readonly nextTurn: Date;
  /** The last 05:00 and the next 05:00, the time of the Orchestrator. */
  readonly orchestratorTurn: Date;
  readonly nextOrchestratorTurn: Date;
  /** The last 02:00, when the nightly reading of a mailbox is due. */
  readonly night: Date;
  readonly midnight: Date;
}

export type Found = Readonly<Record<string, unknown>> & { readonly id: string; readonly due_at: Date };

export interface Acting {
  readonly call: PortCall<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly when: When;
}

/** Stored times that a job of the manifest is queued by, and that the manifest of timers has no entry for. */
export type StoredTime =
  | 'sequence_next_send'
  | 'standing_recheck'
  | 'listening_next_poll'
  | 'export_next_run'
  | 'credential_renewal'
  | 'task_snooze'
  | 'install_path_entry_bar'
  | 'prompt_set_renewal';

export interface Finder {
  readonly timer: TimerKey | StoredTime;
  readonly table: string;
  /**
   * Its query looks back to `since`: the time lies on no record as one that is still open. What fails of it
   * would never be found again, so the sweep keeps where it was for the next minute, and it has no limit.
   */
  readonly looksBack?: true;
  readonly query: (when: When) => RawBuilder<unknown>;
  /** The job that does the work. Null where this row needs none. */
  readonly job?: (row: Found, when: When) => JobToQueue | null;
  /** What the sweep itself changes, in one transaction with the job. It may answer more jobs. */
  readonly change?: (row: Found, acting: Acting) => Promise<readonly JobToQueue[] | undefined>;
}

const unitMs = { second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000 } as const;

/** How long a timer of the manifest lasts, or the distance at which it goes off again. */
export function lengthOf(key: TimerKey, part: 'lasts' | 'every' = 'lasts'): number {
  const length = timer(key)[part];
  const count = length?.counts[0];
  if (!length || count === undefined) throw new Error(`The timer ${key} has no ${part}`);
  return count * unitMs[length.unit];
}
const later = (key: TimerKey, part?: 'lasts' | 'every') =>
  sql`make_interval(secs => ${lengthOf(key, part) / 1000}::double precision)`;

/** What matches the words of a keyword on Reddit where the organization has one (04, 13 section 4). */
const redditAlerts: ProviderKey = 'reddit_alert_service';

/** A mailbox whose consent nobody finished goes with its connection. */
const mailboxGoes = {
  from: ['connecting', 'reconnect_needed'],
  to: 'removed',
  event: 'mailbox.removed',
} as const;

const text = (value: unknown): string => String(value ?? '');
const ref = (row: Found, table: string) => ({ kind: kindOf(table), id: row.id });
const product = (row: Found) => (row.product_id as string | null) ?? null;

/** One job for a record: a second one replaces the first while that has not started. */
const once = (kind: JobKind, payload: Record<string, unknown>, id: string, queue?: string): JobToQueue => ({
  kind,
  payload,
  key: `${kind}:${id}`,
  ...(queue === undefined ? {} : { queue }),
});

/** Wakes the supervisor of a product. */
const turnOf = (product_id: string): JobToQueue =>
  once('run.supervisor_turn', { product_id }, product_id, `supervisor:${product_id}`);

const to = (
  table: MachineTable,
  state: string,
  set: (row: Found) => Record<string, unknown> = () => ({}),
): NonNullable<Finder['change']> => {
  return async (row, { call, machines }) => {
    await machines.transition(call, { table, id: row.id, to: state, set: set(row) });
    return undefined;
  };
};

const write = ({ trx, orgId }: PortCall<Trx>, table: string, id: string, values: Record<string, unknown>) =>
  sql`update ${sql.table(table)} set ${sql.join(
    Object.entries(values).map(([column, value]) => sql`${sql.ref(column)} = ${value}`),
  )} where org_id = ${orgId} and id = ${id}`.execute(trx);

const idsOf = async (trx: Trx, query: RawBuilder<{ id: string }>): Promise<string[]> =>
  (await query.execute(trx)).rows.map((row) => row.id);

/** How long a runner may be off before its work waits for a place in the cloud: `readRunnerPolicy` in SQL. */
const cloudAfter = sql`make_interval(mins => coalesce((select (s.value ->> 'cloud_after_minutes')::integer
  from platform_settings s where s.key = ${runnerPolicyKey}), ${firstRunnerPolicy.cloud_after_minutes}))`;

/** The product is neither paused nor archived, and no pause holds the organization's agents. */
const agentsRun = (orgId: string, productId: RawBuilder<unknown>) => sql`
  not exists (select from products pp where pp.org_id = ${orgId} and pp.id = ${productId} and (pp.paused or pp.state = 'archived'))
  and not exists (select from org_settings os where os.org_id = ${orgId} and os.agents_paused)`;

// --------------------------------------------------------------------------- a request that ended unanswered

/** What waited for an approval goes back. A task whose request was not answered in time is not posted. */
async function releaseWaiting(acting: Acting, approval: Found, wasApproved: boolean): Promise<void> {
  const act = actOf(acting.call);
  const { rows } = await sql<ApprovalRow>`
    select * from approvals where org_id = ${act.orgId} and id = ${approval.id}`.execute(act.trx);
  const [row] = rows;
  if (row === undefined) return;
  await recordsReturn(act, row, 'expired');
  if (wasApproved || row.task_id === null) return;
  const tasks = await idsOf(
    act.trx,
    sql`select id from tasks where org_id = ${act.orgId} and id = ${row.task_id} and state = 'needs_person' and queue_group = 'approve'`,
  );
  for (const id of tasks) {
    const { rows: playRows } = await sql<{ id: string }>`
      select t.id from tasks t
        left join store_reviews sr on sr.org_id = t.org_id and (
          sr.task_id = t.id
          or (${row.record_kind} = 'store_review' and sr.id = ${row.record_id})
        )
        left join venues v on v.id = t.venue_id
      where t.org_id = ${act.orgId} and t.id = ${id} and t.kind = 'stores.review_reply'
        and (sr.store = 'google_play' or (sr.id is null and v.network = 'google_play'))
      limit 1`.execute(act.trx);
    if (playRows.length > 0) {
      await write(act.call, 'tasks', id, { route: 'by_hand', queue_group: 'post_by_hand' });
      await act.call.emit({
        name: 'task.needs_person',
        record: { kind: 'task', id },
        product_id: row.product_id,
      });
    } else {
      await leaveUnposted(acting, id, 'The approval was not answered in time');
    }
  }
}

/** The posts that speak of a launch wait when it is not made (13 section 5.9). Optional by-hand launches block nothing (19 §16). */
async function leaveUnposted({ call, machines }: Acting, id: string, not_posted_reason: string) {
  const { rows } = await sql<{ kind: string; route: string }>`
    select kind, route from tasks where org_id = ${call.orgId} and id = ${id}`.execute(call.trx);
  const task = rows[0];
  await machines.transition(call, { table: 'tasks', id, to: 'not_posted', set: { not_posted_reason } });
  if (!(task?.kind === 'communities.launch_post' && task.route === 'by_hand')) {
    await holdFollowers(actOf(call), [id]);
  }
}

// ------------------------------------------------------------------------------------------ browser sessions

/** The session closes with its reason. A sign-in that never came to an end leaves no profile. */
async function lapseHandoff(row: Found, { call, machines }: Acting, end_reason: string): Promise<void> {
  await machines.transition(call, { table: 'handoffs', id: row.id, to: 'lapsed' });
  const { rows } = await sql<{ id: string; state: string; profile_id: string | null }>`
    select id, state, profile_id from browser_sessions where org_id = ${call.orgId} and id = ${row.session_id} for update`.execute(
    call.trx,
  );
  const session = rows[0];
  if (session?.state !== 'handoff') return;
  await machines.transition(call, {
    table: 'browser_sessions',
    id: session.id,
    to: 'closing',
    set: { ends_as: 'stopped', end_reason },
  });
  if (session.profile_id === null) return;
  const profiles = await sql<{ id: string; signed_in_at: Date | null }>`
    select id, signed_in_at from browser_profiles
    where org_id = ${call.orgId} and id = ${session.profile_id} and state = 'signing_in' for update`.execute(
    call.trx,
  );
  const profile = profiles.rows[0];
  if (profile === undefined) return;
  if (profile.signed_in_at === null) {
    await sql`delete from browser_profiles where org_id = ${call.orgId} and id = ${profile.id}`.execute(
      call.trx,
    );
    return;
  }
  await machines.transition(call, {
    table: 'browser_profiles',
    id: profile.id,
    to: 'needs_sign_in',
    set: { state_reason: 'Nobody finished the sign-in' },
  });
}

const closing = (key: TimerKey, from: string, end_reason: string): Finder => ({
  timer: key,
  table: 'browser_sessions',
  query: ({ orgId }) =>
    sql`select s.id, ${sql.raw(from)} as due_at from browser_sessions s where s.org_id = ${orgId} and s.state = 'running'`,
  change: to('browser_sessions', 'closing', () => ({ ends_as: 'stopped', end_reason })),
});

// ------------------------------------------------------------------------------------------------- mailboxes

const mailQueue = (id: string) => `mailbox:${id}`;

const mailboxJob = (
  key: TimerKey,
  kind: JobKind,
  column: string,
  due: (when: When) => RawBuilder<unknown>,
): Finder => ({
  timer: key,
  table: 'mailboxes',
  query: (when) => sql`
    select m.id, coalesce(${due(when)}, m.created_at) as due_at from mailboxes m
    where m.org_id = ${when.orgId} and m.state in ('checks_failing', 'ramping', 'sending', 'paused_itself', 'paused')
      and (${sql.ref(`m.${column}`)} is null or ${due(when)} <= ${when.now})`,
  job: (row) => once(kind, { mailbox_id: row.id }, row.id, mailQueue(row.id)),
});

/** One step up after a week in which the mailbox really sent and did not pause itself (14 section 4.3). */
async function stepRamp(row: Found, { call, machines, when }: Acting): Promise<undefined> {
  const week = { ramp_week_started_at: when.now };
  if (row.sent !== true || row.paused_itself === true) {
    await write(call, 'mailboxes', row.id, week);
    return;
  }
  const ofPlan = await planLimit(call.trx, when.orgId, 'emails_a_day');
  const ceiling = Math.min(Number(row.cap_ceiling), ofPlan ?? Infinity);
  const cap = Number(row.cap_today);
  if (cap >= ceiling) {
    const clean_weeks_at_ceiling =
      cap >= emailPacing.ceiling_default
        ? Number(row.clean_weeks_at_ceiling) + 1
        : Number(row.clean_weeks_at_ceiling);
    await write(call, 'mailboxes', row.id, { ...week, clean_weeks_at_ceiling });
  } else {
    const step = Math.min(Number(row.ramp_step) + 1, emailPacing.ramp.length);
    const onRamp = emailPacing.ramp[step - 1] ?? 0;
    const next = onRamp > cap ? onRamp : cap + emailPacing.raised_ceiling_step_per_clean_week;
    await write(call, 'mailboxes', row.id, {
      ...week,
      ramp_step: step,
      cap_today: Math.min(next, ceiling),
      clean_weeks_at_ceiling: 0,
    });
    if (next < ceiling) return;
  }
  if (row.state === 'ramping') {
    await machines.transition(call, { table: 'mailboxes', id: row.id, to: 'sending' });
  }
}

// -------------------------------------------------------------------------------------------------- numbers

/** The job that reads a source, by the word in `metric_sources.source`. */
export function collectorOf(source: string): JobKind | null {
  const kind = `collect.${source === 'ga4' ? 'analytics' : source}`;
  return isJobKind(kind) && (jobEntry(kind).payload as readonly string[]).includes('metric_source_id')
    ? kind
    : null;
}

function collect(row: Found): JobToQueue | null {
  const kind = collectorOf(text(row.source));
  if (kind === null) return null;
  const account_id = (row.settings as { account_id?: string } | null)?.account_id;
  if (!(jobEntry(kind).payload as readonly string[]).includes('account_id')) {
    return once(kind, { metric_source_id: row.id }, row.id);
  }
  if (account_id === undefined) return null;
  return once(kind, { metric_source_id: row.id, account_id }, row.id, `account:${account_id}`);
}

/**
 * The days after which a silent source is at risk: what the manifest states, or the larger of a quarter of its
 * memory and one schedule interval plus a day of tries (so a weekly source is never at risk on its next run).
 */
const isWeeklySchedule = (schedule: string): boolean => /^weekly\b/i.test(schedule);
const statedDays = collectors.flatMap(({ key, at_risk_after_days, expires_after_days, schedule }) => {
  const floor = isWeeklySchedule(schedule) ? 8 : 0;
  const computed =
    at_risk_after_days ??
    (expires_after_days !== null ? Math.max(1, Math.round(expires_after_days / 4)) : null);
  if (computed === null || (at_risk_after_days === null && computed >= floor)) return [];
  return [[key.slice('collect.'.length), Math.max(computed, floor)] as const];
});
const atRiskDays = sql`case m.source ${sql.join(
  statedDays.map(([source, days]) => sql`when ${source}::text then ${days}::integer`),
  sql` `,
)} else greatest(1, round(m.expires_after_days / 4.0))::integer end`;

// ----------------------------------------------------------------------------------------------- connections

// --------------------------------------------------------------------------------------------------- notices

const notice = (key: TimerKey, due: RawBuilder<unknown>, where: RawBuilder<unknown>): Finder => ({
  timer: key,
  table: 'notifications',
  query: ({ orgId }) =>
    sql`select n.id, ${due} as due_at from notifications n where n.org_id = ${orgId} and ${where}`,
  job: (row) => once('notify.nudge', { notification_id: row.id }, row.id),
});
const isNudged = sql`n.next_nudge_at is not null and n.state in ('sent', 'nudged', 'escalated')`;
const isStop = sql`n.urgency = 'stop'`;
/** The times of a hand-off's notice are its own: 5 and 20 minutes after it opened. */
const isHandoff = sql`n.event = 'handoff.opened'`;

const exportTypes: Readonly<Record<string, string>> = {
  csv: 'text/csv',
  json: 'application/json',
  jsonl: 'application/x-ndjson',
};

const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const days = sql`array[${sql.join(weekdays)}]::text[]`;

/**
 * One row for each person whose digest is on, at the last time of day that has passed in their own zone: that
 * of their schedule, then of their profile, then the organization's. The notifier's `settingsOf` reads it so.
 */
const digest = (key: TimerKey, onReviewDay: boolean): Finder => ({
  timer: key,
  table: 'memberships',
  looksBack: true,
  query: ({ orgId, zone, unknownZones, now, since }) => sql`
    select d.* from (
      select m.id, s.review_day, z.zone, (case when l.at > (${now}::timestamptz at time zone z.zone)
          then l.at - interval '1 day' else l.at end) at time zone z.zone as due_at
      from memberships m
      left join notification_schedules s on s.org_id = m.org_id and s.membership_id = m.id
      left join app.people_of_org() p on p.membership_id = m.id
      cross join lateral (select coalesce(s.time_zone, p.time_zone) as zone) own
      cross join lateral (select case when own.zone is null or own.zone = any (${[...unknownZones]}::text[])
        then ${zone} else own.zone end as zone) z
      cross join lateral (select date_trunc('day', ${now}::timestamptz at time zone z.zone)
        + coalesce(s.digest_at, time '07:00') as at) l
      where m.org_id = ${orgId} and m.state = 'active' and coalesce(s.digest_on, true)) d
    where d.due_at > ${since}
      and coalesce(d.review_day = (${days})[extract(isodow from d.due_at at time zone d.zone)::integer], false)
        = ${onReviewDay}`,
  job: (row) => once('notify.digest', { membership_id: row.id }, `${row.id}:${dayOf(row.due_at)}`),
});

// ------------------------------------------------------------------------------------------------- decisions

const decision = (key: TimerKey, kinds: readonly (typeof decisionKinds)[number][]): Finder[] =>
  kinds.map((kind) => {
    const { table, waitsIn } = decisionRecords[kind];
    return {
      timer: key,
      table,
      query: ({ orgId }) =>
        kind === 'product_profile'
          ? sql`select t.id, t.next_answer_by as due_at from product_profile t
              where t.org_id = ${orgId} and t.next_answer_by is not null and ${agentsRun(orgId, sql`t.product_id`)}
                and t.version = (select max(n.version) from product_profile n where n.org_id = t.org_id and n.product_id = t.product_id)`
          : sql`select t.id, t.answer_by as due_at from ${sql.table(table)} t
              where t.org_id = ${orgId} and t.state = ${waitsIn} and t.default_action <> 'wait' and ${agentsRun(orgId, sql`t.product_id`)}
                and not (${kind} = 'audience' and exists (
                  select from campaigns c where c.org_id = t.org_id and c.audience_id = t.id and c.state = 'proposed'))`,
      job: (row) => once('decision.default', { record_kind: kind, record_id: row.id }, `${kind}:${row.id}`),
    };
  });

// ------------------------------------------------------------------------------------------------- the timers

const dayString = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);

const engineMeta = new Map<string, (typeof answerEngines)[number]>(
  answerEngines.map((one) => [one.key, one]),
);

/**
 * One round before `ends_on`, open the unchanged next version and its renewal approval so sampling continues
 * (or waits for a person) before `prompt_set_end` retires the running set (chapter 10 section 5.1, chapter 21 section 18).
 */
async function renewPromptSet(row: Found, { call, machines, when }: Acting): Promise<undefined> {
  const productId = text(row.product_id);
  if (productId === null || call.orgId === null) return undefined;
  const setting = row.setting as JsonObject;
  await sql`select pg_advisory_xact_lock(hashtextextended(${`prompt sets ${productId}`}, 0))`.execute(
    call.trx,
  );
  const newer = await call.trx
    .selectFrom('prompt_sets')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', productId)
    .where(sql<boolean>`setting = ${json(setting)}`)
    .where('version', '>', Number(row.version))
    .where('state', 'in', ['draft', 'waiting_release', 'released'])
    .limit(1)
    .executeTakeFirst();
  if (newer !== undefined) return undefined;

  const heldIds = (row.prompt_ids as readonly string[]) ?? [];
  const prompts =
    heldIds.length === 0
      ? []
      : await call.trx
          .selectFrom('prompts')
          .select(['id', 'text', 'state'])
          .where('org_id', '=', call.orgId)
          .where('id', 'in', [...heldIds])
          .execute();
  const promptById = new Map(prompts.map((one) => [one.id, one]));
  const promptIds = heldIds.filter((id) => promptById.get(id)?.state !== 'retired');
  const retiredTexts = heldIds
    .filter((id) => promptById.get(id)?.state === 'retired')
    .map((id) => promptById.get(id)?.text ?? '');
  if (promptIds.length === 0) return undefined;

  const maxRow = await call.trx
    .selectFrom('prompt_sets')
    .select(sql<number>`coalesce(max(version), 0)::int`.as('max_version'))
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', productId)
    .where(sql<boolean>`setting = ${json(setting)}`)
    .executeTakeFirstOrThrow();

  const engines = ((row.engines as readonly string[]) ?? []).slice();
  const apiEngines = ((row.api_engines as readonly string[]) ?? []).slice();
  const runsPerRound = Number(row.runs_per_round);
  const promptRuns = (row.prompt_runs as Record<string, number>) ?? {};
  const pacing = (row.pacing as Record<string, unknown>) ?? {};
  const endsOn = new Date(
    when.now.getTime() + answerSampling.release_windows * answerSampling.rounds_per_block * 7 * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);

  const created = await call.trx
    .insertInto('prompt_sets')
    .values({
      org_id: call.orgId,
      product_id: productId,
      version: Math.max(maxRow.max_version, Number(row.version)) + 1,
      setting: json(setting),
      engines,
      api_engines: apiEngines,
      runs_per_round: runsPerRound,
      prompt_runs: json(promptRuns as JsonObject),
      pacing: json(pacing as JsonObject),
      prompt_ids: promptIds,
      ends_on: endsOn,
      created_by: null,
      created_via_login_id: typeof row.created_via_login_id === 'string' ? row.created_via_login_id : null,
      created_by_agent: row.created_by_agent === true,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const accountRows = await call.trx
    .selectFrom('accounts as account')
    .innerJoin('venues as venue', 'venue.id', 'account.venue_id')
    .select(['account.id', 'venue.network as engine', 'account.handle'])
    .where('account.org_id', '=', call.orgId)
    .where('account.removed_at', 'is', null)
    .where(
      'venue.network',
      'in',
      answerEngines.map(({ key }) => key),
    )
    .orderBy('account.created_at')
    .orderBy('account.id')
    .execute();
  const orderedEngines = answerEngines.map(({ key }) => key).filter((key) => engines.includes(key));
  const payload: PromptSetPayload = {
    prompt_set_id: created.id,
    product_id: created.product_id,
    version: created.version,
    setting: setting as PromptSetPayload['setting'],
    prompts: promptIds.map((id) => ({
      id,
      text: promptById.get(id)?.text ?? '',
      runs: promptRuns[id] ?? runsPerRound,
    })),
    engines: orderedEngines.map((engine) => {
      const byApi = apiEngines.includes(engine);
      const needsAccount = engineMeta.get(engine)?.sign_in === 'sampling_account';
      return {
        engine,
        interface: byApi ? 'api' : 'consumer',
        accounts:
          byApi || !needsAccount
            ? []
            : accountRows.filter((one) => one.engine === engine).map(({ id, handle }) => ({ id, handle })),
      };
    }),
    runs_per_round: runsPerRound,
    pacing: {
      conversations_per_account_per_hour:
        typeof pacing.conversations_per_account_per_hour === 'number'
          ? pacing.conversations_per_account_per_hour
          : answerSampling.conversations_per_account_per_hour,
      hours_between_runs_of_a_prompt:
        typeof pacing.hours_between_runs_of_a_prompt === 'number'
          ? pacing.hours_between_runs_of_a_prompt
          : answerSampling.hours_between_runs_of_a_prompt,
    },
    ends_on: endsOn,
    changes_from: {
      version: Number(row.version),
      added: [],
      retired: retiredTexts,
      ends_on: dayString(row.ends_on),
    },
  };

  const { answer_by, default_action } = await waits.promptSet(call, created);
  await call.trx
    .updateTable('prompt_sets')
    .set({ answer_by, default_action, release_requested_at: when.now })
    .where('org_id', '=', call.orgId)
    .where('id', '=', created.id)
    .execute();

  const desk = deskFor(call, machines, { mcp: true, outbound: true, agents: true });
  const approval = await insertRequest(desk, {
    item: storedItem({
      payload,
      product_id: created.product_id,
      record: { kind: 'prompt_set', id: created.id },
      standing_kind: null,
      note: null,
    }),
    hash: payloadHash(payload),
    wait: { because: 'never_standing' },
    told: true,
    operation: 'sample.set_release',
  });
  await recordsWait(desk, approval, true);
  return undefined;
}

export const finders: readonly Finder[] = [
  // Product
  {
    timer: 'product_question_reminder',
    table: 'products',
    query: ({ orgId }) => sql`select p.id, p.profile_reminder_at as due_at from products p
      where p.org_id = ${orgId} and p.state = 'profile_proposed' and p.profile_reminder_at is not null`,
    async change(row, { call }) {
      await write(call, 'products', row.id, { profile_reminder_at: null });
      const { rows } = await sql<{ id: string }>`
        select n.id from notifications n where n.org_id = ${call.orgId} and n.event = 'product.profile_proposed'
          and n.product_id = ${row.id} and n.state in ('sent', 'nudged', 'escalated')
          and exists (select from product_profile f cross join jsonb_array_elements(f.questions) q
            where f.org_id = n.org_id and f.product_id = ${row.id} and q ->> 'answered_at' is null
              and f.version = (select max(o.version) from product_profile o where o.org_id = f.org_id and o.product_id = f.product_id))
        order by n.created_at desc limit 1`.execute(call.trx);
      return rows.map(({ id }) => once('notify.nudge', { notification_id: id }, id));
    },
  },
  {
    timer: 'product_planning_goes_on',
    table: 'products',
    query: ({ orgId }) => sql`select p.id, p.profile_go_on_at as due_at from products p
      where p.org_id = ${orgId} and p.state = 'profile_proposed' and p.profile_go_on_at is not null`,
    change: to('products', 'planning'),
  },

  // Plan item
  {
    timer: 'plan_item_gate_opens',
    table: 'plan_items',
    query: ({ orgId, zone }) => sql`
      select i.id, i.product_id, i.blocked_until::timestamp at time zone ${zone} as due_at from plan_items i
      where i.org_id = ${orgId} and i.gate_state = 'blocked_until'
        and i.state in ('proposed', 'accepted', 'running', 'disputed')`,
    async change(row, { call }) {
      await write(call, 'plan_items', row.id, { gate_state: 'open', blocked_until: null });
      return [turnOf(text(row.product_id))];
    },
  },

  // Task
  {
    timer: 'task_daily_queue_turn',
    table: 'agents',
    query: ({ orgId, turn, orchestratorTurn }) => sql`
      select a.id, a.kind, a.product_id,
        coalesce(a.next_turn_at, case when a.kind = 'orchestrator' then ${orchestratorTurn}::timestamptz else ${turn}::timestamptz end) as due_at
      from agents a left join products p on p.org_id = a.org_id and p.id = a.product_id
      where a.org_id = ${orgId} and a.kind in ('orchestrator', 'supervisor') and a.removed_at is null and not a.paused
        and (a.kind = 'orchestrator' or (p.state <> 'archived' and not p.paused))`,
    async change(row, { call, when }) {
      const supervisor = row.kind === 'supervisor';
      const next_turn_at = supervisor ? when.nextTurn : when.nextOrchestratorTurn;
      await write(call, 'agents', row.id, { next_turn_at });
      if (!supervisor) return [once('run.orchestrator_turn', {}, when.orgId)];
      const product_id = text(row.product_id);
      await releaseWithRoom(actOf(call), product_id);
      return [turnOf(product_id)];
    },
  },
  {
    timer: 'task_by_hand_reminder',
    table: 'tasks',
    query: ({ orgId }) => sql`
      select t.id, t.product_id, t.needs_person_at + least(${later('task_by_hand_reminder')},
        make_interval(hours => coalesce(v.stale_after_hours, 48)) / 2) as due_at
      from tasks t left join venues v on v.id = t.venue_id
      where t.org_id = ${orgId} and t.state = 'needs_person' and t.queue_group = 'post_by_hand' and t.reminded_at is null
        and t.remind_at is null`,
    async change(row, { call }) {
      await write(call, 'tasks', row.id, { reminded_at: call.clock.now() });
      await call.emit({ name: 'task.due', record: ref(row, 'tasks'), product_id: product(row) });
      return undefined;
    },
  },
  {
    timer: 'task_snooze',
    table: 'tasks',
    query: ({ orgId }) => sql`select t.id, t.product_id, t.remind_at as due_at from tasks t
      where t.org_id = ${orgId} and t.state = 'needs_person' and t.remind_at is not null`,
    async change(row, { call }) {
      await write(call, 'tasks', row.id, { remind_at: null });
      await call.emit({ name: 'task.due', record: ref(row, 'tasks'), product_id: product(row) });
      return undefined;
    },
  },
  {
    timer: 'task_by_hand_stale',
    table: 'tasks',
    query: ({ orgId }) => sql`
      select t.id, t.state, t.product_id, t.account_id, t.opportunity_id, case when t.state = 'held' then t.window_ends_at else least(t.window_ends_at,
        t.needs_person_at + make_interval(hours => coalesce(v.stale_after_hours, 48))) end as due_at
      from tasks t left join venues v on v.id = t.venue_id
      where t.org_id = ${orgId} and (t.state = 'held' or (t.state = 'needs_person' and t.queue_group = 'post_by_hand'))`,
    async change(row, acting) {
      if (row.state === 'held') {
        await leaveUnposted(acting, row.id, 'The window ended while this task was held');
        return undefined;
      }
      // Look for an already-recorded live placement by the task's account handle before marking not_posted.
      if (row.account_id !== null) {
        const { rows: found } = await sql<{ id: string }>`
          select p.id from placements p
            join accounts a on a.org_id = p.org_id and a.id = ${row.account_id}
          where p.org_id = ${acting.call.orgId} and p.state = 'live'
            and (p.task_id = ${row.id} or (p.account_id = a.id and p.url in (
              select d.answers_url from drafts d where d.org_id = p.org_id and d.task_id = ${row.id} and d.answers_url is not null
            )))
          limit 1`.execute(acting.call.trx);
        if (found[0] !== undefined) {
          await write(acting.call, 'placements', found[0].id, { verified_by: 'listener' });
          await acting.machines.transition(acting.call, { table: 'tasks', id: row.id, to: 'done' });
          return undefined;
        }
      }
      await leaveUnposted(acting, row.id, 'Nobody posted it before the conversation went stale');
      if (row.account_id !== null && row.opportunity_id !== null) {
        return [
          once('listen.conversation', { opportunity_id: text(row.opportunity_id) }, text(row.opportunity_id)),
        ];
      }
      return undefined;
    },
  },

  // Check result
  {
    timer: 'check_result_retry',
    table: 'guardrail_checks',
    query: ({ orgId }) => sql`
      select g.id, g.product_id, g.draft_version_id, g.asset_id, g.check_key, g.not_run_since, g.retry_at as due_at,
        t.kind as task_kind, d.title, d.campaign_id, d.mailbox_id
      from guardrail_checks g left join draft_versions v on v.org_id = g.org_id and v.id = g.draft_version_id
        left join drafts d on d.org_id = g.org_id and d.id = v.draft_id
        left join tasks t on t.org_id = d.org_id and t.id = d.task_id
      where g.org_id = ${orgId} and g.result = 'not_run' and g.retry_at is not null`,
    async change(row, { call, machines, when }) {
      const since = row.not_run_since as Date;
      if (when.now.getTime() - since.getTime() < lengthOf('check_result_retry')) {
        await machines.transition(call, { table: 'guardrail_checks', id: row.id, to: 'pending' });
        if (row.draft_version_id === null) {
          return [once('asset.demo_check', { asset_id: row.asset_id }, text(row.asset_id))];
        }
        const draft_version_id = text(row.draft_version_id);
        return [once('draft.run_checks', { draft_version_id }, draft_version_id)];
      }
      await write(call, 'guardrail_checks', row.id, { retry_at: null });
      if (row.draft_version_id !== null) await countNeverChecked(actOf(call), text(row.draft_version_id));
      if (row.product_id !== null) {
        await raiseTask(call, {
          product_id: text(row.product_id),
          campaign_id: row.campaign_id as string | null,
          kind: unblocking(row),
          title: `A check could not run: ${text(row.title) || text(row.check_key)}`,
          reason: `The check ${text(row.check_key)} was tried for an hour and could not run`,
          record: ref(row, 'guardrail_checks'),
        });
      }
      return undefined;
    },
  },

  // Approval
  {
    timer: 'approval_expiry',
    table: 'approvals',
    query: ({
      orgId,
    }) => sql`select a.id, a.draft_version_id, a.task_id, a.record_kind, a.record_id, a.expires_at as due_at
      from approvals a where a.org_id = ${orgId} and a.state = 'pending'`,
    async change(row, acting) {
      const { call, machines } = acting;
      await machines.transition(call, { table: 'approvals', id: row.id, to: 'expired' });
      await releaseWaiting(acting, row, false);
      return undefined;
    },
  },
  {
    timer: 'approval_leaves_at',
    table: 'approvals',
    // A sequence sends by its enrollments, and a prompt set by its rounds. A row
    // that holds the input of a caught call sends nothing: it is about no draft and of no kind. An item that a
    // breakpoint caught is sent like any other.
    query: ({
      orgId,
      now,
    }) => sql`select a.id, a.account_id, a.mailbox_id, a.leaves_at as due_at from approvals a
      where a.org_id = ${orgId} and a.state = 'approved' and a.sending_since is null and a.refused_at is null
        and (a.kind <> 'breakpoint' or a.standing_kind is not null or a.record_kind is not null
          or a.draft_version_id is not null)
        and a.use_by > ${now} and coalesce(a.record_kind, '') not in ('sequence', 'prompt_set')
        and a.operation not in ('outreach.sequence_start', 'sample.set_release')`,
    job: (row) =>
      once(
        'send.approved',
        { approval_id: row.id },
        row.id,
        row.account_id !== null
          ? `account:${text(row.account_id)}`
          : row.mailbox_id !== null
            ? `mailbox:${text(row.mailbox_id)}`
            : undefined,
      ),
  },
  {
    timer: 'approval_use_by',
    table: 'approvals',
    query: ({
      orgId,
    }) => sql`select a.id, a.draft_version_id, a.task_id, a.record_kind, a.record_id, a.operation,
        a.use_by as due_at
      from approvals a where a.org_id = ${orgId} and a.state = 'approved' and a.sending_since is null
        and not exists (select from prompt_sets o where o.org_id = a.org_id and o.approval_id = a.id and o.state = 'released')`,
    async change(row, acting) {
      const { call, machines } = acting;
      const lasts = coversSends(row);
      await machines.transition(call, { table: 'approvals', id: row.id, to: lasts ? 'used' : 'expired' });
      if (!lasts) await releaseWaiting(acting, row, true);
      return undefined;
    },
  },
  {
    timer: 'second_reader_retry',
    table: 'drafts',
    query: ({ orgId }) => sql`
      select d.id, d.second_reader_since, d.second_reader_retry_at as due_at, a.draft_version_id, a.held_under_id
      from drafts d
        join lateral (select p.draft_version_id, p.held_under_id from approvals p
          join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
          where p.org_id = d.org_id and v.draft_id = d.id and p.state = 'pending' and p.held_under_id is not null
            and p.second_reader = 'not_run'
          order by p.created_at desc limit 1) a on true
      where d.org_id = ${orgId} and d.second_reader_retry_at is not null`,
    async change(row, { call, when }) {
      const since = row.second_reader_since as Date | null;
      const read = {
        draft_version_id: text(row.draft_version_id),
        standing_approval_id: text(row.held_under_id),
      };
      const over = since !== null && when.now.getTime() - since.getTime() >= lengthOf('second_reader_retry');
      if (over) {
        await giveUpReading(actOf(call), read);
        return undefined;
      }
      const next = new Date(when.now.getTime() + lengthOf('second_reader_retry', 'every'));
      await write(call, 'drafts', row.id, { second_reader_retry_at: next });
      return [{ kind: 'release.second_reader', payload: read, key: readingKey(read) }];
    },
  },

  // Standing approval
  {
    timer: 'standing_approval_end',
    table: 'standing_approvals',
    query: ({ orgId }) =>
      sql`select s.id, s.ends_at as due_at from standing_approvals s where s.org_id = ${orgId} and s.state in ('active', 'paused')`,
    job: (row) => once('standing.expire', { standing_approval_id: row.id }, row.id),
  },
  {
    timer: 'standing_approval_ending_soon',
    table: 'standing_approvals',
    query: ({
      orgId,
      now,
    }) => sql`select s.id, s.ends_at - ${later('standing_approval_ending_soon')} as due_at
      from standing_approvals s
      where s.org_id = ${orgId} and s.state in ('active', 'paused') and s.ending_soon_at is null and s.ends_at > ${now}`,
    job: (row) => once('standing.expire', { standing_approval_id: row.id }, row.id),
  },
  {
    timer: 'standing_approval_proposal',
    table: 'standing_approvals',
    query: ({ orgId }) => sql`select s.id, s.created_at + ${later('standing_approval_proposal')} as due_at
      from standing_approvals s where s.org_id = ${orgId} and s.state = 'proposed'`,
    change: to('standing_approvals', 'ended', () => ({ end_reason: 'Nobody gave it in 28 days' })),
  },

  {
    // Every request that waits inside its scope goes through the release step again (21 section 8.1).
    timer: 'standing_recheck',
    table: 'standing_approvals',
    looksBack: true,
    query: ({
      orgId,
      since,
    }) => sql`select s.id, greatest(s.given_at, s.resumed_at) as due_at from standing_approvals s
      where s.org_id = ${orgId} and s.state = 'active' and greatest(s.given_at, s.resumed_at) > ${since}`,
    job: (row) => once('release.recheck', { standing_approval_id: row.id }, row.id),
  },

  // Decisions
  ...decision('decision_wait', ['plan_item', 'campaign', 'audience', 'product_profile']),
  ...decision('revision_answer_by', ['revision']),
  ...decision('lesson_answer_by', ['org_lesson']),
  ...decision('prompt_set_answer_by', ['prompt_set']),

  // Notices
  notice(
    'approval_nudge',
    sql`n.next_nudge_at`,
    sql`${isNudged} and n.urgency = 'needs_you' and n.record_kind = 'approval'`,
  ),
  notice(
    'notice_needs_you_nudge',
    sql`n.next_nudge_at`,
    sql`${isNudged} and n.urgency = 'needs_you' and n.record_kind <> 'approval'`,
  ),
  notice(
    'notice_stop_nudge',
    sql`n.next_nudge_at`,
    sql`${isNudged} and ${isStop} and not (${isHandoff}) and n.nudge_count < 2`,
  ),
  notice(
    'notice_stop_nudge_daily',
    sql`n.next_nudge_at`,
    sql`${isNudged} and ${isStop} and not (${isHandoff}) and n.nudge_count >= 2`,
  ),
  notice(
    'notice_escalation_backup',
    sql`greatest(n.created_at, n.snoozed_until) + ${later('notice_escalation_backup')}`,
    sql`n.state in ('sent', 'nudged') and ${isStop} and n.told_backup_at is null
      and exists (select from org_settings o where o.org_id = n.org_id and o.backup_person_id is not null)`,
  ),
  notice(
    'notice_escalation_owners',
    sql`greatest(n.created_at, n.snoozed_until) + ${later('notice_escalation_owners')}`,
    sql`n.state in ('sent', 'nudged', 'escalated') and ${isStop} and n.told_owners_at is null`,
  ),
  notice('notice_snooze', sql`n.snoozed_until`, sql`n.state = 'snoozed'`),
  notice('handoff_reminder', sql`n.next_nudge_at`, sql`${isNudged} and ${isHandoff}`),
  digest('notice_digest', false),
  digest('weekly_review_day', true),

  // Runs alone until
  {
    timer: 'runway_compute',
    table: 'organizations',
    looksBack: true,
    query: ({
      orgId,
      midnight,
      since,
    }) => sql`select o.id, ${midnight}::timestamptz as due_at from organizations o
      where o.id = ${orgId} and ${midnight}::timestamptz > ${since}`,
    job: (row) => once('runway.compute', {}, row.id),
  },
  {
    timer: 'runway_low',
    table: 'products',
    looksBack: true,
    query: ({
      orgId,
      since,
    }) => sql`select p.id, p.org_id, p.first_stop_at - ${later('runway_low')} as due_at from products p
      where p.org_id = ${orgId} and p.state <> 'archived' and p.first_stop_at - ${later('runway_low')} > ${since}`,
    job: (row) => once('runway.compute', {}, text(row.org_id)),
  },

  // Placement and lead
  {
    timer: 'placement_live_check',
    table: 'placements',
    query: ({ orgId }) =>
      sql`select p.id, p.created_at, p.next_check_at as due_at from placements p where p.org_id = ${orgId} and p.next_check_at is not null`,
    async change(row, { call, when }) {
      await write(call, 'placements', row.id, {
        next_check_at: nextPlacementCheck(row.created_at as Date, when.now),
      });
      return [once('placement.check_live', { placement_id: row.id }, row.id)];
    },
  },
  {
    timer: 'lead_snooze',
    table: 'leads',
    query: ({ orgId }) =>
      sql`select l.id, l.product_id, l.campaign_id, l.audience_id, l.kind, l.snoozed_until as due_at from leads l where l.org_id = ${orgId} and l.snoozed_until is not null`,
    async change(row, { call, machines, when }) {
      await machines.transition(call, {
        table: 'leads',
        id: row.id,
        to: 'qualified',
        event: 'lead.woke',
        set: { snoozed_until: null, closed_reason: null, closed_note: null },
      });
      const productId = text(row.product_id);
      if (productId !== null) {
        const campaignId = row.campaign_id as string | null;
        const audienceId = row.audience_id as string | null;
        const kind = text(row.kind);
        const { rows: covered } =
          campaignId === null || audienceId === null
            ? { rows: [] }
            : await sql<{ id: string }>`
                select s.id from standing_approvals s
                where s.org_id = ${call.orgId}
                  and s.product_id = ${productId}
                  and s.kind = 'email_first'
                  and s.state = 'active'
                  and s.starts_at <= ${when.now}
                  and s.ends_at > ${when.now}
                  and s.scope ->> 'campaign' = ${campaignId}
                  and s.scope ->> 'lead_kind' = ${kind}
                  and s.scope -> 'audience_rule' ->> 'audience_id' = ${audienceId}
                limit 1`.execute(call.trx);
        if (covered.length === 0) {
          await raiseTask(call, {
            product_id: productId,
            kind: 'outreach.list_review',
            title: 'Follow up with woke lead',
            reason: 'The snooze period ended and the lead is qualified again.',
            record: { kind: 'lead', id: row.id },
            minutes: 5,
          });
        }
      }
      return undefined;
    },
  },
  {
    timer: 'lead_close',
    table: 'leads',
    query: ({ orgId }) => sql`
      select l.id, max(m.sent_at) + ${later('lead_close')} as due_at,
        (array_agg(e.stopped_reason order by e.state_changed_at desc) filter (where e.stopped_reason is not null))[1] as stopped_reason
      from leads l join sequence_enrollments e on e.org_id = l.org_id and e.lead_id = l.id
        left join sequence_messages m on m.org_id = e.org_id and m.enrollment_id = e.id
      where l.org_id = ${orgId} and l.stage = 'in_sequence' and l.snoozed_until is null
      group by l.id having bool_and(e.state in ('done', 'stopped')) and max(m.sent_at) is not null`,
    change: to('leads', 'closed', (row) => {
      const reason = String(row.stopped_reason ?? '');
      const closed_reason =
        reason === 'unsubscribe' || reason === 'opt_out' || reason === 'suppressed'
          ? 'declined'
          : reason === 'hard_bounce' || reason === 'bounce'
            ? 'wrong_person'
            : 'no_reply';
      return { closed_reason };
    }),
  },

  // Mail
  mailboxJob(
    'mail_thread_poll',
    'mail.sync',
    'last_synced_at',
    () => sql`m.last_synced_at + ${later('mail_thread_poll', 'every')}`,
  ),
  mailboxJob(
    'mail_thread_full_check',
    'mail.full_check',
    'last_full_check_at',
    ({ night }) =>
      sql`case when m.last_full_check_at < ${night}::timestamptz then ${night}::timestamptz else 'infinity' end`,
  ),
  mailboxJob(
    'mailbox_sending_checks',
    'mail.check_sending',
    'checked_at',
    () => sql`m.checked_at + ${later('mailbox_sending_checks', 'every')}`,
  ),
  {
    timer: 'mailbox_ramp_step',
    table: 'mailboxes',
    query: ({ orgId }) => sql`
      select m.id, m.state, m.ramp_step, m.cap_today, m.cap_ceiling, m.clean_weeks_at_ceiling,
        m.ramp_week_started_at + ${later('mailbox_ramp_step', 'every')} as due_at,
        exists (select from sequence_messages x join sequences s on s.org_id = x.org_id and s.id = x.sequence_id
            where x.org_id = m.org_id and s.mailbox_id = m.id and x.sent_at >= m.ramp_week_started_at)
          or exists (select from approvals a where a.org_id = m.org_id and a.mailbox_id = m.id and a.used_at >= m.ramp_week_started_at)
          as sent,
        exists (select from events v where v.org_id = m.org_id and v.record_kind = 'mailbox' and v.record_id = m.id
          and v.name = 'mailbox.paused_itself' and v.at >= m.ramp_week_started_at) as paused_itself
      from mailboxes m
      where m.org_id = ${orgId} and m.state in ('ramping', 'sending') and m.ramp_started_at is not null and m.ramp_week_started_at is not null`,
    change: stepRamp,
  },
  {
    timer: 'sequence_soft_bounce_retry',
    table: 'sequence_messages',
    query: ({
      orgId,
    }) => sql`select x.id, x.sequence_id, x.enrollment_id, s.mailbox_id, x.next_try_at as due_at
      from sequence_messages x join sequences s on s.org_id = x.org_id and s.id = x.sequence_id
      where x.org_id = ${orgId} and x.state = 'retrying' and s.state = 'running'`,
    job: (row) => sendStep(row, text(row.enrollment_id)),
  },
  {
    timer: 'sequence_out_of_office_hold',
    table: 'sequence_enrollments',
    query: ({ orgId }) => sql`select e.id, e.held_until as due_at from sequence_enrollments e
      where e.org_id = ${orgId} and e.state = 'held' and e.held_until is not null`,
    change: to('sequence_enrollments', 'scheduled', (row) => ({ next_send_at: row.due_at })),
  },
  {
    // The next step, or the end of the wait after the last one: the job then says that the person is done.
    timer: 'sequence_next_send',
    table: 'sequence_enrollments',
    query: ({ orgId }) => sql`select e.id, e.sequence_id, s.mailbox_id, e.next_send_at as due_at
      from sequence_enrollments e join sequences s on s.org_id = e.org_id and s.id = e.sequence_id
      where e.org_id = ${orgId} and e.state in ('scheduled', 'waiting') and s.state = 'running' and e.next_send_at is not null
        and not exists (select from sequence_messages x where x.org_id = e.org_id and x.enrollment_id = e.id and x.state = 'retrying')`,
    job: (row) => sendStep(row, row.id),
  },
  {
    // Its last day passed, or every person reached an end. The job that sends for it closes both, under the lock of
    // the mailbox, so that no mail is on its way meanwhile. One that has nobody at all is finished here.
    timer: 'sequence_end',
    table: 'sequences',
    query: ({ orgId }) => sql`
      select s.id, s.id as sequence_id, s.mailbox_id, e.one as enrollment_id,
        case when e.is_open then s.not_after
          else least(s.not_after, coalesce(e.ended_at, s.started_at, s.state_changed_at)) end as due_at
      from sequences s cross join lateral (
        select (array_agg(e.id order by e.id))[1] as one, max(e.state_changed_at) as ended_at,
          coalesce(bool_or(e.state in ('scheduled', 'waiting', 'held')), false) as is_open
        from sequence_enrollments e where e.org_id = s.org_id and e.sequence_id = s.id) e
      where s.org_id = ${orgId} and s.state = 'running'`,
    async change(row, { call, machines }) {
      if (row.enrollment_id !== null) return [sendStep(row, text(row.enrollment_id))];
      await machines.transition(call, { table: 'sequences', id: row.id, to: 'finished' });
      return undefined;
    },
  },

  // Browser session
  closing('browser_no_progress', `s.last_progress_at + interval '3 minutes'`, 'no_progress'),
  closing(
    'browser_session_length',
    `coalesce(s.deadline_at, s.running_at + interval '15 minutes')`,
    'deadline',
  ),
  {
    timer: 'handoff_reminder',
    table: 'handoffs',
    query: ({ orgId }) => sql`select h.id, h.next_reminder_at as due_at from handoffs h
      where h.org_id = ${orgId} and h.state = 'open' and h.next_reminder_at is not null`,
    change: to('handoffs', 'open'),
  },
  {
    timer: 'handoff_pick_up',
    table: 'handoffs',
    query: ({ orgId }) =>
      sql`select h.id, h.session_id, h.lapses_at as due_at from handoffs h where h.org_id = ${orgId} and h.state = 'open'`,
    async change(row, acting) {
      await lapseHandoff(row, acting, 'handoff_lapsed');
      return undefined;
    },
  },
  {
    timer: 'handoff_idle_person',
    table: 'handoffs',
    query: ({ orgId }) => sql`select h.id, h.session_id,
        coalesce(h.last_input_at, h.taken_at) + ${later('handoff_idle_person')} as due_at
      from handoffs h where h.org_id = ${orgId} and h.state = 'taken'`,
    async change(row, acting) {
      await lapseHandoff(row, acting, 'person_idle');
      return undefined;
    },
  },
  {
    timer: 'runner_offline',
    table: 'browser_sessions',
    // The broker chooses the place when the session starts. From here it waits for a place in the cloud.
    query: ({ orgId }) => sql`select s.id, r.offline_since, r.offline_since + ${cloudAfter} as due_at
      from browser_sessions s join accounts a on a.org_id = s.org_id and a.id = s.account_id
        join browser_profiles p on p.org_id = a.org_id and p.account_id = a.id and p.place = 'runner'
        join runners r on r.org_id = p.org_id and r.id = p.runner_id
      where s.org_id = ${orgId} and s.state = 'queued' and s.waits_for = 'runner' and a.runs_on = 'runner_first'
        and r.offline_since is not null
        and exists (select from browser_profiles c where c.org_id = a.org_id and c.account_id = a.id
          and c.place = 'cloud' and c.state = 'ready')`,
    async change(row, { call }) {
      await write(call, 'browser_sessions', row.id, {
        waits_for: 'cloud_slot',
        runner_offline_since: row.offline_since,
      });
      return undefined;
    },
  },
  {
    timer: 'task_retry_after_handoff',
    table: 'tasks',
    query: ({ orgId, turn }) => sql`
      select t.id, t.handoff_tries, ${turn}::timestamptz as due_at
      from tasks t join lateral (select h.state, h.ended_at from handoffs h
          join browser_sessions s on s.org_id = h.org_id and s.id = h.session_id
          where h.org_id = t.org_id and s.task_id = t.id order by h.opened_at desc limit 1) l on true
      where t.org_id = ${orgId} and t.state = 'needs_person' and t.handoff_tries < ${timer('task_retry_after_handoff').tries ?? 3}
        and l.state = 'lapsed' and l.ended_at <= ${turn}::timestamptz`,
    change: async (row, { call, machines, when }) => {
      await machines.transition(call, {
        table: 'tasks',
        id: row.id,
        to: 'scheduled',
        set: { handoff_tries: Number(row.handoff_tries) + 1, due_date: when.today },
      });
      return undefined;
    },
  },
  {
    timer: 'keep_alive_visit',
    table: 'browser_profiles',
    query: ({ orgId }) => sql`select p.id, p.account_id, p.keep_alive_due_at as due_at from browser_profiles p
      where p.org_id = ${orgId} and p.state = 'ready' and p.keep_alive_due_at is not null`,
    job: (row) =>
      once(
        'browser.keep_alive',
        { account_id: row.account_id },
        text(row.account_id),
        `account:${text(row.account_id)}`,
      ),
  },

  // Run
  {
    timer: 'run_wait_deadline',
    table: 'runs',
    query: ({ orgId }) =>
      sql`select r.id, r.product_id, r.agent_type, r.wait_until as due_at from runs r where r.org_id = ${orgId} and r.state = 'waiting'`,
    // The queue and the key of the engine's own jobs, so that no run is worked twice at a time.
    job: (row, { orgId }) => ({
      kind: 'run.step',
      payload: { run_id: row.id },
      key: `run:${row.id}`,
      queue: queueOf({
        id: row.id,
        orgId,
        productId: row.product_id as string | null,
        agentType: row.agent_type as Parameters<typeof queueOf>[0]['agentType'],
      }),
    }),
  },

  // Connection
  {
    timer: 'connection_health_check',
    table: 'connections',
    query: ({
      orgId,
    }) => sql`select c.id, coalesce(c.next_check_at, c.last_checked_at, c.connected_at) as due_at
      from connections c where c.org_id = ${orgId} and c.state in ('healthy', 'degraded')`,
    async change(row, { call, when }) {
      await write(call, 'connections', row.id, {
        next_check_at: new Date(when.now.getTime() + lengthOf('connection_health_check', 'every')),
      });
      return [once('connection.health_check', { connection_id: row.id }, row.id)];
    },
  },
  {
    timer: 'connection_unfinished_consent',
    table: 'connections',
    query: ({ orgId }) =>
      sql`select c.id, c.consent_expires_at as due_at from connections c where c.org_id = ${orgId} and c.state = 'connecting'`,
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'connections', id: row.id, to: 'removed' });
      await call.trx
        .deleteFrom('connection_secrets')
        .where('org_id', '=', call.orgId)
        .where('connection_id', '=', row.id)
        .execute();
      const mailboxes = await idsOf(
        call.trx,
        sql`select id from mailboxes where org_id = ${call.orgId} and connection_id = ${row.id} and state <> 'removed'`,
      );
      for (const id of mailboxes) await follow(actOf(call), 'mailboxes', id, mailboxGoes);
      return undefined;
    },
  },
  {
    timer: 'connection_consent_ending',
    table: 'connections',
    query: ({ orgId }) => sql`
      select c.id, c.label,
        coalesce(c.grant_ends_at, case when not c.renews_itself then c.access_ends_at end) as access_ends_at,
        coalesce(c.grant_ends_at, case when not c.renews_itself then c.access_ends_at end) - ${later('connection_consent_ending')} as due_at,
        ${connectionUse}, p.product_id
      from connections c join lateral ${connectionProduct} p on true
      where c.org_id = ${orgId} and c.state in ('healthy', 'degraded')
        and (c.grant_ends_at is not null or not c.renews_itself)
        and c.lapse_task_at is null`,
    async change(row, { call }) {
      await write(call, 'connections', row.id, { lapse_task_at: call.clock.now() });
      const label = text(row.label) || text(row.provider);
      await raiseTask(call, {
        product_id: text(row.product_id),
        kind: reconnectKind(row as ConnectionUse),
        title: `Renew the access to ${label}`,
        reason: `The access to ${label} ends on ${dayOf(row.access_ends_at as Date)}`,
        record: ref(row, 'connections'),
      });
      return undefined;
    },
  },
  {
    timer: 'credential_renewal',
    table: 'connections',
    query: ({ orgId }) => sql`select c.id, c.access_ends_at - interval '10 minutes' as due_at
      from connections c where c.org_id = ${orgId} and c.state in ('healthy', 'degraded') and c.renews_itself`,
    job: (row) => once('connection.renew_credential', { connection_id: row.id }, row.id),
  },

  // Agent login
  login('agent_login_renewal', sql`l.level <> 'administer'`),
  login('agent_login_administer', sql`l.level = 'administer'`),
  {
    // A token for a script. Those of a login end with the login above.
    timer: 'api_token_expiry',
    table: 'api_tokens',
    query: ({ orgId }) => sql`select t.id, t.expires_at as due_at from api_tokens t
      where t.org_id = ${orgId} and t.state = 'active' and t.login_id is null`,
    change: to('api_tokens', 'expired'),
  },

  // Open source
  {
    // No time of its own: it is due as soon as the numbers of the repository say other than the path does.
    timer: 'install_path_entry_bar',
    table: 'install_paths',
    query: ({ orgId, today }) => pathsAtOtherBar(orgId, today),
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'install_paths', id: row.id, to: text(row.to_state) });
      return undefined;
    },
  },

  // Answers
  {
    timer: 'sample_round_opening',
    table: 'prompt_sets',
    query: ({ orgId, now }) => sql`
      select s.id, s.product_id, d.due_at from prompt_sets s
      join products p on p.org_id = s.org_id and p.id = s.product_id
      cross join lateral (select (date_trunc('day', ${now}::timestamptz at time zone 'UTC') - make_interval(days =>
        mod(7 + extract(isodow from ${now}::timestamptz at time zone 'UTC')::integer
          - array_position(${days}, p.sample_day), 7))) at time zone 'UTC' as due_at) d
      where s.org_id = ${orgId} and s.state = 'released' and p.state <> 'archived' and s.released_at <= d.due_at
        and (p.sample_day_set_at is null or d.due_at >= p.sample_day_set_at)
        and (s.ends_on is null or s.ends_on > (${now}::timestamptz at time zone 'UTC')::date)
        and not exists (select from prompt_sets n where n.org_id = s.org_id and n.product_id = s.product_id and n.setting = s.setting
          and n.state = 'released' and n.version > s.version and n.released_at <= d.due_at)
        and not exists (select from sample_rounds r join prompt_sets o on o.org_id = r.org_id and o.id = r.prompt_set_id
          where r.org_id = s.org_id and r.product_id = s.product_id and o.setting = s.setting and r.trigger = 'schedule'
            and r.opens_at >= d.due_at)`,
    job: (row) =>
      once('sample.round_plan', { product_id: row.product_id, prompt_set_id: row.id }, text(row.id)),
  },
  {
    timer: 'sample_round_closing',
    table: 'sample_rounds',
    query: ({ orgId }) => sql`select r.id, r.opened_at + ${later('sample_round_closing')} as due_at
      from sample_rounds r where r.org_id = ${orgId} and r.state = 'open'`,
    job: (row) => once('sample.round_close', { round_id: row.id }, row.id),
  },
  {
    timer: 'prompt_set_renewal',
    table: 'prompt_sets',
    query: ({ orgId, now }) => sql`
      select s.id, s.product_id, s.version, s.setting, s.engines, s.api_engines, s.runs_per_round,
        s.prompt_runs, s.pacing, s.prompt_ids, s.ends_on, s.approval_id, s.created_via_login_id, s.created_by_agent,
        (s.ends_on - 7)::timestamp at time zone 'UTC' as due_at
      from prompt_sets s
      join products p on p.org_id = s.org_id and p.id = s.product_id
      where s.org_id = ${orgId} and s.state = 'released' and s.ends_on is not null
        and p.state <> 'archived'
        and s.ends_on::timestamp at time zone 'UTC' > ${now}
        and cardinality(s.prompt_ids) > 0 and cardinality(s.engines) > 0
        and not exists (select from prompt_sets n where n.org_id = s.org_id and n.product_id = s.product_id
          and n.setting = s.setting and n.version > s.version
          and n.state in ('draft', 'waiting_release', 'released'))
        and not exists (select from approvals a where a.org_id = s.org_id and a.record_kind = 'prompt_set'
          and a.record_id = s.id and a.state = 'pending')`,
    change: renewPromptSet,
  },
  {
    timer: 'prompt_set_end',
    table: 'prompt_sets',
    query: ({ orgId }) => sql`select s.id, s.approval_id, s.ends_on::timestamp at time zone 'UTC' as due_at
      from prompt_sets s where s.org_id = ${orgId} and s.state = 'released' and s.ends_on is not null`,
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'prompt_sets', id: row.id, to: 'retired' });
      // A later version may have been released under the same yes.
      const used = await idsOf(
        call.trx,
        sql`select a.id from approvals a where a.org_id = ${call.orgId} and a.id = ${row.approval_id} and a.state = 'approved'
          and not exists (select from prompt_sets o where o.org_id = a.org_id and o.approval_id = a.id and o.state = 'released')`,
      );
      for (const id of used) await machines.transition(call, { table: 'approvals', id, to: 'used' });
      return undefined;
    },
  },

  // Revision, lesson, proposal
  {
    timer: 'reading_due',
    table: 'revisions',
    query: ({ orgId }) => sql`
      select v.id, min(n.due_on)::timestamp at time zone 'UTC' as due_at
      from revisions v left join readings r on r.org_id = v.org_id and r.id = v.reading_id
        join readings n on n.org_id = v.org_id and n.product_id = v.product_id
          and case when r.id is null then n.due_on > (v.created_at at time zone 'UTC')::date
            else n.block_start > r.block_start end
      where v.org_id = ${orgId} and v.state in ('proposed', 'in_discussion') and v.default_action = 'wait' group by v.id`,
    change: to('revisions', 'expired'),
  },
  {
    timer: 'lesson_expiry',
    table: 'org_lessons',
    query: ({
      orgId,
    }) => sql`select l.id, coalesce(l.expires_at, l.created_at + ${later('lesson_expiry')}) as due_at
      from org_lessons l where l.org_id = ${orgId} and l.state = 'proposed' and l.default_action = 'wait'`,
    change: to('org_lessons', 'expired'),
  },
  {
    timer: 'knowledge_proposal_expiry',
    table: 'learning_proposals',
    query: ({
      orgId,
    }) => sql`select l.id, coalesce(l.expires_at, l.created_at + ${later('knowledge_proposal_expiry')}) as due_at
      from learning_proposals l where l.org_id = ${orgId} and l.org_id is not null and l.state in ('proposed', 'compared')`,
    change: to('learning_proposals', 'expired'),
  },
  {
    timer: 'reading_made',
    table: 'readings',
    query: ({ orgId }) => sql`select r.id, r.product_id, r.due_on::timestamp at time zone 'UTC' as due_at
      from readings r where r.org_id = ${orgId} and r.state = 'due' and r.run_id is null`,
    job: (row) => once('run.analyst_reading', { product_id: row.product_id, reading_id: row.id }, row.id),
  },

  // Webhook
  {
    timer: 'webhook_delivery_tries',
    table: 'webhook_deliveries',
    // A minute late: its own job, which the try before it queued, has had its turn.
    query: ({
      orgId,
    }) => sql`select d.id, d.webhook_id, d.event_number, d.next_try_at + interval '1 minute' as due_at
      from webhook_deliveries d join webhooks w on w.org_id = d.org_id and w.id = d.webhook_id
      where d.org_id = ${orgId} and d.state = 'retrying' and w.state in ('active', 'failing')
        and d.event_number > w.sends_after_number and not exists (
        select from webhook_deliveries o where o.org_id = d.org_id and o.webhook_id = d.webhook_id
          and o.event_number is not distinct from d.event_number and o.try > d.try)`,
    job: (row) => ({
      kind: 'webhook.deliver',
      payload: { webhook_id: row.webhook_id, event_number: row.event_number },
      key: deliveryKey(text(row.webhook_id), Number(row.event_number)),
    }),
  },

  // Store experiment
  {
    timer: 'experiment_read_after',
    table: 'store_experiments',
    query: ({ orgId, now }) => sql`
      select e.id, e.product_id, e.element, e.store, e.read_after::timestamp at time zone 'UTC' as due_at
      from store_experiments e where e.org_id = ${orgId} and e.state = 'running'
        and e.started_at + ${later('experiment_extension')} > ${now} and not exists (
        select from tasks t where t.org_id = e.org_id and t.record_kind = 'store_experiment' and t.record_id = e.id
          and t.kind = 'stores.experiment_read' and (t.due_date >= e.read_after
            or t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')))`,
    async change(row, { call }) {
      await raiseTask(call, {
        product_id: text(row.product_id),
        kind: 'stores.experiment_read',
        title: `Read the result of the experiment on ${text(row.element)}`,
        reason: 'Its read date has come. No interim result was read before it',
        record: ref(row, 'store_experiments'),
        prepared: true,
      });
      return undefined;
    },
  },
  {
    timer: 'experiment_extension',
    table: 'store_experiments',
    query: ({ orgId }) => sql`
      select e.id, e.started_at, e.read_after, least((e.read_after + 7)::timestamp at time zone 'UTC',
        e.started_at + ${later('experiment_extension')}) as due_at
      from store_experiments e where e.org_id = ${orgId} and e.state = 'running' and e.result is null`,
    async change(row, { call, machines, when }) {
      const ends = new Date((row.started_at as Date).getTime() + lengthOf('experiment_extension'));
      if (ends <= when.now) {
        await machines.transition(call, {
          table: 'store_experiments',
          id: row.id,
          to: 'ended',
          set: { result: json({ verdict: 'no difference shown' }) },
        });
        return undefined;
      }
      const next = await sql<{ day: string }>`
        select least(e.read_after + 7, ${dayOf(ends)}::date)::text as day from store_experiments e
        where e.org_id = ${call.orgId} and e.id = ${row.id}`.execute(call.trx);
      const day = next.rows[0]?.day;
      await write(call, 'store_experiments', row.id, { read_after: day, last_day: day });
      return undefined;
    },
  },

  // Sources of numbers
  {
    timer: 'metric_source_retry',
    table: 'metric_sources',
    query: ({ orgId }) => sql`select m.id, m.source, m.settings, m.next_run_at as due_at from metric_sources m
      join products p on p.org_id = m.org_id and p.id = m.product_id
      where m.org_id = ${orgId} and m.is_on and p.state <> 'archived'
        and m.next_run_at is not null and (not m.is_paid or m.paid_confirmed_at is not null)`,
    job: collect,
  },
  {
    timer: 'metric_source_at_risk',
    table: 'metric_sources',
    query: ({ orgId }) => sql`
      select m.id, m.product_id, m.source, m.target, m.last_ok_at,
        coalesce(m.last_ok_at, m.created_at) + make_interval(days => ${atRiskDays}) as due_at
      from metric_sources m
      join products p on p.org_id = m.org_id and p.id = m.product_id
      where m.org_id = ${orgId} and m.is_on and p.state <> 'archived' and m.state in ('ok', 'late')`,
    async change(row, { call, machines }) {
      const last = row.last_ok_at as Date | null;
      const reason = `${last === null ? 'No good run yet' : `No good run since ${dayOf(last)}`}, and the source forgets`;
      await machines.transition(call, {
        table: 'metric_sources',
        id: row.id,
        to: 'at_risk',
        set: { state_reason: reason },
        params: { source: text(row.source) },
      });
      await raiseTask(call, {
        product_id: text(row.product_id),
        kind: 'measure.repair',
        title: `Reconnect ${text(row.source)} ${text(row.target)}`.trim(),
        reason,
        record: ref(row, 'metric_sources'),
      });
      return undefined;
    },
  },

  // Listening, exports, invitations
  {
    timer: 'opportunity_expiry',
    table: 'opportunities',
    query: ({ orgId }) => sql`select o.id, o.stale_at as due_at from opportunities o
      where o.org_id = ${orgId} and o.state in ('new', 'queued') and o.stale_at is not null
        and not exists (select from tasks t where t.org_id = o.org_id and t.opportunity_id = o.id
          and t.state = any(${sql.val([...openStates])}::text[]))`,
    change: to('opportunities', 'expired', () => ({ freshness: 'stale' })),
  },
  {
    timer: 'listening_next_poll',
    table: 'listening_queries',
    // Reddit is read in a member's own session, and an alert service adds to it where one is connected. Every
    // other place, and Reddit by its API, is searched. One that nobody reads for us is not polled (13 section 4).
    query: ({ orgId }) => sql`select q.id, q.network = 'reddit' and r.route = 'browser' as in_session,
        q.next_poll_at as due_at, a.id as account_id,
        exists (select from connections c where c.org_id = q.org_id and c.provider = ${redditAlerts}
          and c.state in ('healthy', 'degraded')) as has_alerts
      from listening_queries q join products p on p.org_id = q.org_id and p.id = q.product_id
        left join venues venue on venue.id = q.venue_id
        left join org_venue_overrides own on own.org_id = q.org_id and own.venue_id = venue.id
        left join venues site on site.network = venue.network and site.is_network and not venue.is_network
        left join org_venue_overrides net on net.org_id = q.org_id and net.venue_id = site.id
        cross join lateral (select coalesce(${routeInForce('listen_route')}, 'api') as route) r
        left join lateral (select a.id from accounts a join venues v on v.id = a.venue_id
          where v.network = q.network and a.org_id = q.org_id and a.removed_at is null and a.paused_at is null
          order by a.created_at limit 1) a on true
      where q.org_id = ${orgId} and q.state = 'active' and q.next_poll_at is not null and not p.paused and p.state <> 'archived'
        and r.route in ('api', 'browser')
        and (q.network <> 'reddit' or r.route = 'api' or a.id is not null or exists (select from connections c
          where c.org_id = q.org_id and c.provider = ${redditAlerts} and c.state in ('healthy', 'degraded')))`,
    async change(row) {
      const search = once('listen.search', { listening_query_id: row.id }, row.id);
      if (row.in_session !== true) return [search];
      const monitor =
        row.account_id === null
          ? []
          : [
              once(
                'listen.keyword_monitor',
                { listening_query_id: row.id, account_id: row.account_id },
                row.id,
                `account:${text(row.account_id)}`,
              ),
            ];
      return row.has_alerts === true ? [...monitor, search] : monitor;
    },
  },
  {
    timer: 'export_next_run',
    table: 'export_schedules',
    query: ({ orgId }) =>
      sql`select x.id, x.name, x.holds, x.format, x.every, x.next_run_at as due_at from export_schedules x where x.org_id = ${orgId}`,
    async change(row, { call, when }) {
      const id = call.ids.next();
      const storedHolds = row.holds as {
        readonly records: readonly string[];
        readonly from?: string | null;
        readonly to?: string | null;
        readonly window_days?: number | null;
        readonly product_id?: string | null;
      };
      const fileHolds =
        storedHolds.from == null && typeof storedHolds.window_days === 'number'
          ? {
              ...storedHolds,
              from: addDays(when.today, -(storedHolds.window_days - 1)),
              to: when.today,
            }
          : storedHolds;
      await call.trx
        .insertInto('files')
        .values({
          id,
          org_id: when.orgId,
          kind: 'export',
          r2_key: orgFileKey(when.orgId, 'export', id),
          name: text(row.name),
          holds: json(fileHolds) as never,
          product_id: storedHolds.product_id ?? null,
          content_type: exportTypes[text(row.format)] ?? 'application/octet-stream',
          export_schedule_id: row.id,
        })
        .execute();
      await sql`update export_schedules set last_run_at = ${when.now}, next_run_at = (
          select min(g.at) from generate_series(1, 400) n cross join lateral (select
            ((next_run_at at time zone ${when.zone}) + n * (('1 ' || every)::interval)) at time zone ${when.zone} as at) g
          where g.at > ${when.now}) where org_id = ${when.orgId} and id = ${row.id}`.execute(call.trx);
      return [once('data.export', { file_id: id }, id)];
    },
  },
  {
    timer: 'export_expiry',
    table: 'files',
    query: ({ orgId }) => sql`select f.id, f.expires_at as due_at from files f
      where f.org_id = ${orgId} and f.state in ('ready', 'failed') and f.expires_at is not null`,
    change: to('files', 'deleted'),
  },
  {
    timer: 'invitation_expiry',
    table: 'invitations',
    query: ({ orgId }) =>
      sql`select i.id, i.expires_at as due_at from invitations i where i.org_id = ${orgId} and i.state = 'open'`,
    change: to('invitations', 'expired'),
  },
  {
    timer: 'draft_open_slots_expiry',
    table: 'drafts',
    query: ({ orgId }) =>
      sql`select d.id, d.task_id, v.created_at + ${later('draft_open_slots_expiry')} as due_at
        from drafts d
        join tasks t on t.org_id = d.org_id and t.id = d.task_id
        join lateral (
          select created_at, open_slots
          from draft_versions
          where org_id = d.org_id and draft_id = d.id
          order by version desc
          limit 1
        ) v on true
        where d.org_id = ${orgId}
          and d.state <> 'discarded'
          and t.state in ('scheduled', 'preparing', 'needs_person', 'held')
          and jsonb_typeof(v.open_slots) = 'array'
          and jsonb_array_length(v.open_slots) > 0`,
    async change(row, { call, machines }) {
      const taskId = text(row.task_id);
      await machines.transition(call, {
        table: 'tasks',
        id: taskId,
        to: 'cancelled',
        set: { cancel_reason: 'Open slots went unfilled for 14 days; returned to the plan.' },
      });
      return undefined;
    },
  },
];

function sendStep(row: Found, enrollment_id: string): JobToQueue {
  const payload = { sequence_id: row.sequence_id, enrollment_id };
  return once('send.sequence_message', payload, enrollment_id, mailQueue(text(row.mailbox_id)));
}

/** The tokens of a login that ran out go with it. */
function login(key: TimerKey, where: RawBuilder<unknown>): Finder {
  return {
    timer: key,
    table: 'mcp_logins',
    query: ({ orgId }) =>
      sql`select l.id, l.expires_at as due_at from mcp_logins l where l.org_id = ${orgId} and l.state = 'active' and ${where}`,
    async change(row, { call, machines }) {
      await machines.transition(call, { table: 'mcp_logins', id: row.id, to: 'expired' });
      const tokens = await idsOf(
        call.trx,
        sql`select id from api_tokens where org_id = ${call.orgId} and login_id = ${row.id} and state = 'active'`,
      );
      for (const id of tokens) await machines.transition(call, { table: 'api_tokens', id, to: 'expired' });
      return undefined;
    },
  };
}
