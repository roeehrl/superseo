/**
 * What a scope would have let out in the last 28 days, and what it would let out in the next 14. It stores nothing
 * and asks no model. Chapter 28 section 2.5, chapter 18a section 8.11.
 */

import { agentType } from '@superseo/api-contract/manifest/agents';
import {
  type StandingKind,
  standingKind,
  standingLimits,
} from '@superseo/api-contract/manifest/standing-kinds';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { flagged, readChecks } from '../release/checks.ts';
import { type ItemFacts, readFacts } from '../release/facts.ts';
import { describeScope, readScope, type ScopeInput, type StandingRow, shownHash } from '../release/index.ts';
import { loadOf, timesOf } from '../release/payload.ts';
import { type ApprovalRow, aboutRow } from '../release/rows.ts';
import { type Caps, capSlot, type Released, releasedUnder, zoneOf } from '../release/slots.ts';
import { addDays, localTime, momentOf } from '../release/zone.ts';
import { isTold, whyItWaits } from './approvals.ts';
import { asBefore, couldCover, wouldCover } from './covering.ts';
import { examplesOf, missingExamples, pickExamples, showExamples, wholeExamples } from './examples.ts';
import { checkPossible } from './held-by.ts';
import { shownScope, storedScope } from './scope-words.ts';
import { capsOf, findStanding, readingDesk } from './standings.ts';
import { plannedUnder } from './start-examples.ts';

type Preview = Wire<MainData<'standing.preview'>>;
type Input = MainInput<'standing.preview'>;
type Because = NonNullable<Preview['past']['items'][number]['waits_because']>;

const day = 86_400_000;
const pastDays = standingLimits.propose_window_days;
const nextDays = 14;

/** What a call gave, in the words of the release rule. */
export const scopeInput = (input: {
  readonly product_id: string;
  readonly kind: StandingKind;
  readonly venue_id?: string | null | undefined;
  readonly account_id?: string | null | undefined;
  readonly mailbox_id?: string | null | undefined;
  readonly route?: string | null | undefined;
  readonly scope: Parameters<typeof storedScope>[1];
}): ScopeInput => ({
  product_id: input.product_id,
  kind: input.kind,
  venue_id: input.venue_id ?? null,
  account_id: input.account_id ?? null,
  mailbox_id: input.mailbox_id ?? null,
  ...(input.route == null ? {} : { route: input.route }),
  scope: storedScope(input.kind, input.scope),
});

export const capsGiven = (caps: {
  readonly per_day?: number | null | undefined;
  readonly per_week?: number | null | undefined;
}): Caps => ({
  ...(caps.per_day == null ? {} : { per_day: caps.per_day }),
  ...(caps.per_week == null ? {} : { per_week: caps.per_week }),
});

async function scopeOf(
  ctx: ReadContext,
  input: Input,
): Promise<{ scope: ScopeInput; row: StandingRow | null }> {
  if (input.standing_approval_id !== undefined) {
    if (input.kind !== undefined || input.scope !== undefined) {
      throw refuse.invalid(
        'standing_approval_id',
        'Give the id of one that is stored, or a scope. Not both.',
      );
    }
    const row = await findStanding(ctx, input.standing_approval_id);
    return {
      row,
      scope: {
        product_id: row.product_id ?? '',
        kind: row.kind,
        venue_id: row.venue_id,
        account_id: row.account_id,
        mailbox_id: row.mailbox_id,
        route: row.route,
        scope: row.scope,
      },
    };
  }
  const { product_id, kind, scope } = input;
  if (product_id === undefined || kind === undefined || scope === undefined) {
    throw refuse.invalid(
      'scope',
      'Give the product, the kind and the scope, or the id of one that is stored.',
    );
  }
  return { row: null, scope: scopeInput({ ...input, product_id, kind, scope }) };
}

/** The newest request or release of each text in the window. A text that was asked for twice left once. */
async function readPast(ctx: ReadContext, row: StandingRow, since: Date) {
  const rows = await ctx.trx
    .selectFrom('approvals')
    .leftJoin('draft_versions as version', (join) =>
      join
        .onRef('version.id', '=', 'approvals.draft_version_id')
        .onRef('version.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .leftJoin('sequences as sequence', (join) =>
      join
        .onRef('sequence.id', '=', 'approvals.record_id')
        .onRef('sequence.org_id', '=', 'approvals.org_id')
        .on('approvals.record_kind', '=', 'sequence'),
    )
    .selectAll('approvals')
    .select([
      'version.author_kind',
      'draft.id as draft_id',
      'draft.title as draft_title',
      'sequence.name as sequence_name',
    ])
    .where('approvals.org_id', '=', ctx.orgId)
    .where('approvals.product_id', '=', row.product_id)
    .where('approvals.standing_kind', '=', row.kind)
    .where('approvals.created_at', '>=', since)
    .where('approvals.created_at', '<=', ctx.now)
    .where(isTold)
    .orderBy('approvals.created_at', 'desc')
    .orderBy('approvals.id', 'desc')
    .execute();
  const seen = new Set<string>();
  return rows
    .filter((item) => {
      if (!couldCover(row, aboutRow(item))) return false;
      const key = `${item.draft_id ?? item.record_id ?? item.id} ${item.venue_id}`;
      return seen.has(key) ? false : seen.add(key);
    })
    .reverse();
}

/** Why it would have waited for a person although it is inside the scope. Null: it would have left. */
async function whyWaited(
  ctx: ReadContext,
  item: ApprovalRow & { readonly author_kind: string | null },
  facts: ItemFacts,
): Promise<{ because: Because; says: string } | null> {
  const says = (because: Because, columns: Partial<ApprovalRow> = {}) => ({
    because,
    says: whyItWaits({ ...item, waits_because: because, ...columns }),
  });
  if (item.kind === 'breakpoint') return says('breakpoint');
  if (item.author_kind === 'person_agent' || facts.sequence?.by_agent === true) return says('agent_text');
  if (item.waits_because === 'check') return says('check');
  if (item.draft_version_id !== null) {
    const found = flagged(await readChecks(ctx.trx, ctx.orgId, item.draft_version_id));
    if (found !== undefined) return says('check', { waits_check: found.check });
  }
  return item.second_reader === 'disagreed' ? says('second_reader') : null;
}

const datesFrom = (first: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => addDays(first, index));

interface Under {
  readonly row: StandingRow;
  readonly caps: Caps;
  readonly zone: string;
}

async function past(ctx: ReadContext, { row, caps, zone }: Under): Promise<Preview['past']> {
  const today = localTime(ctx.now, zone).date;
  const from = addDays(today, 1 - pastDays);
  const items: {
    -readonly [Key in keyof Preview['past']['items'][number]]: Preview['past']['items'][number][Key];
  }[] = [];
  const released: Released[] = [];
  for (const item of await readPast(ctx, row, momentOf({ date: from, minutes: 0 }, zone))) {
    const about = aboutRow(item);
    const facts = asBefore(await readFacts(ctx.trx, ctx.orgId, about));
    if (!(await wouldCover(ctx, row, about, facts, item.created_at))) continue;
    const payload = item.payload as ReleasePayload;
    const load = loadOf(payload);
    const wait = await whyWaited(ctx, item, facts);
    const asked = Math.max(item.created_at.getTime(), timesOf(payload).send_at?.getTime() ?? 0);
    const at = new Date(asked + row.hold_minutes * 60_000);
    const leaves_at =
      wait === null
        ? capSlot({
            caps,
            released,
            load,
            from: at,
            until: new Date(at.getTime() + standingLimits.max_days * day),
            zone,
          })
        : null;
    if (leaves_at !== null) released.push({ leaves_at, load });
    items.push({
      approval_id: item.id,
      title: item.draft_title || item.sequence_name || standingKind(row.kind as StandingKind).covers,
      at: item.created_at,
      units: load.units,
      leaves_at,
      waits_because: wait?.because ?? null,
      says: wait?.says ?? (leaves_at === null ? 'It is more than the caps let out in a day' : null),
    });
  }
  const on = (at: Date | string | null) => (at === null ? null : localTime(new Date(at), zone).date);
  const left = items.filter(({ leaves_at }) => leaves_at !== null);
  return {
    from,
    to: today,
    would_have_left: left.length,
    would_have_waited: items.length - left.length,
    units_left: left.reduce((sum, { units }) => sum + units, 0),
    days: datesFrom(from, pastDays).map((date) => ({
      date,
      left: left.filter(({ leaves_at }) => on(leaves_at) === date).length,
      waited: items.filter(({ leaves_at, at }) => leaves_at === null && on(at) === date).length,
    })),
    items,
  };
}

/** What it let out already and has not left yet: inside its hold, behind a cap, or on the day of its slot. */
async function releasedAndUnsent(ctx: ReadContext, id: string) {
  const rows = await ctx.trx
    .selectFrom('approvals')
    .leftJoin('tasks as task', (join) =>
      join.onRef('task.id', '=', 'approvals.task_id').onRef('task.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('draft_versions as version', (join) =>
      join
        .onRef('version.id', '=', 'approvals.draft_version_id')
        .onRef('version.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .leftJoin('sequences as sequence', (join) =>
      join
        .onRef('sequence.id', '=', 'approvals.record_id')
        .onRef('sequence.org_id', '=', 'approvals.org_id')
        .on('approvals.record_kind', '=', 'sequence'),
    )
    .select([
      'approvals.id',
      'approvals.task_id',
      'approvals.leaves_at',
      'task.title as task_title',
      'task.due_date',
      'draft.title as draft_title',
      'sequence.name as sequence_name',
    ])
    .where('approvals.org_id', '=', ctx.orgId)
    .where('approvals.standing_approval_id', '=', id)
    .where('approvals.kind', '=', 'standing')
    .where('approvals.state', '=', 'approved')
    .where('approvals.refused_at', 'is', null)
    .where('approvals.sending_since', 'is', null)
    .where('approvals.sends_done', '=', 0)
    .where('approvals.leaves_at', 'is not', null)
    .orderBy('approvals.leaves_at')
    .orderBy('approvals.id')
    .execute();
  return rows.flatMap(({ leaves_at, task_title, draft_title, sequence_name, ...row }) =>
    leaves_at === null
      ? []
      : [{ ...row, leaves_at, title: task_title || draft_title || sequence_name || '' }],
  );
}

async function next(
  ctx: ReadContext,
  { row, caps, zone }: Under,
  storedId: string | null,
): Promise<Preview['next']> {
  const today = localTime(ctx.now, zone).date;
  const last = addDays(today, nextDays - 1);
  const { rows, tasks } = await plannedUnder(ctx, row);
  const waiting = storedId === null ? [] : await releasedAndUnsent(ctx, storedId);
  const released: Released[] =
    storedId === null ? [] : [...(await releasedUnder(ctx.trx, ctx.orgId, storedId))];
  const out = new Set(waiting.map(({ task_id }) => task_id));
  const planned = tasks
    // What was approved already leaves by that yes. What this one released itself is counted from its own rows.
    .filter(
      (task) =>
        !out.has(task.id) &&
        !['approved', 'used'].includes(task.approval?.state ?? '') &&
        task.due_date <= last,
    )
    .map((task) => {
      const due = momentOf({ date: task.due_date, minutes: task.due_minutes ?? 0 }, zone);
      return { task, at: new Date(Math.max(due.getTime(), ctx.now.getTime())) };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.task.id.localeCompare(b.task.id));
  const titles = new Map(
    planned.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('tasks')
            .select(['id', 'title'])
            .where('org_id', '=', ctx.orgId)
            .where(
              'id',
              'in',
              planned.map(({ task }) => task.id),
            )
            .execute()
        ).map(({ id, title }) => [id, title] as const),
  );
  const until = new Date(ctx.now.getTime() + standingLimits.max_days * day);
  const items: {
    task_id: string | null;
    approval_id: string | null;
    title: string;
    due_date: string | null;
    leaves_on: string;
  }[] = [];
  let later = 0;
  // Their days are in the caps already: `releasedUnder` counted them.
  for (const { id, task_id, title, due_date, leaves_at } of waiting) {
    const leaves_on = localTime(new Date(Math.max(leaves_at.getTime(), ctx.now.getTime())), zone).date;
    if (leaves_on > last) later += 1;
    else items.push({ task_id, approval_id: id, title, due_date, leaves_on });
  }
  for (const { task, at } of planned) {
    const sequence = rows.sequences.find(({ id }) => id === task.sequence_id);
    const units = Math.max(1, sequence?.enrollments.length ?? 1);
    const load = { units, per_day: Math.min(units, sequence?.cap_per_day ?? units) };
    const leavesAt = capSlot({ caps, released, load, from: at, until, zone });
    if (leavesAt === null) {
      later += 1;
      continue;
    }
    released.push({ leaves_at: leavesAt, load });
    const leaves_on = localTime(leavesAt, zone).date;
    if (leaves_on > last) later += 1;
    else
      items.push({
        task_id: task.id,
        approval_id: null,
        title: titles.get(task.id) ?? '',
        due_date: task.due_date,
        leaves_on,
      });
  }
  items.sort((a, b) => (a.leaves_on < b.leaves_on ? -1 : a.leaves_on > b.leaves_on ? 1 : 0));
  return {
    from: today,
    to: last,
    would_leave: items.length,
    days: datesFrom(today, nextDays).map((date) => ({
      date,
      leave: items.filter(({ leaves_on }) => leaves_on === date).length,
    })),
    items,
    later,
  };
}

/**
 * What it costs to keep one working: a second reading of each item. The organization's own readings say what one
 * costs. Without any it is the most that a step of the Reviewer may cost, which reads the same text.
 */
async function budgetFor(ctx: ReadContext, items: number): Promise<{ cents: number; is_known: boolean }> {
  const { rows } = await sql<{ each: number | null }>`
    select avg(cost_micros)::float8 as each from model_calls
    where org_id = ${ctx.orgId} and task = 'reviewer.second' and outcome = 'ok' and not is_shadow
      and created_at >= ${new Date(ctx.now.getTime() - pastDays * day)}`.execute(ctx.trx);
  const each = rows[0]?.each ?? null;
  const { budget } = agentType('reviewer');
  const micros = each ?? budget.budget_micros / budget.max_steps;
  // It stops itself when all of it is spent, so there is always a cent more than it needs.
  return { cents: Math.ceil((micros * items) / 10_000) + 1, is_known: each !== null };
}

/** How many it may let out in its whole period: what the caps allow, or else what the last weeks and the plan say. */
function mostItems(caps: Caps, days: number, pastCount: number, nextCount: number): number {
  const byDay = caps.per_day === undefined ? Number.POSITIVE_INFINITY : caps.per_day * days;
  const byWeek = caps.per_week === undefined ? Number.POSITIVE_INFINITY : caps.per_week * Math.ceil(days / 7);
  const most = Math.min(byDay, byWeek);
  if (Number.isFinite(most)) return most;
  return Math.max(1, Math.ceil((pastCount * days) / pastDays), Math.ceil((nextCount * days) / nextDays));
}

export async function previewScope(ctx: ReadContext, input: Input): Promise<Preview> {
  await mustBeThere(ctx, input);
  const { scope, row } = await scopeOf(ctx, input);
  const described = await describeScope(readingDesk(ctx), scope);
  if (row === null) {
    await checkPossible(ctx, {
      kind: scope.kind,
      route: described.route,
      venue_id: scope.venue_id ?? null,
      account_id: scope.account_id ?? null,
      mailbox_id: scope.mailbox_id ?? null,
    });
  }
  const kind = scope.kind as StandingKind;
  const caps = input.caps === undefined ? ((row?.caps ?? {}) as Caps) : capsGiven(input.caps);
  const same = await ctx.trx
    .selectFrom('standing_approvals')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('fingerprint', '=', described.fingerprint)
    .where('state', 'in', ['proposed', 'active', 'paused'])
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const endsAt = row?.ends_at ?? new Date(ctx.now.getTime() + standingLimits.default_days * day);
  const asRow = {
    ...(row ?? {}),
    product_id: scope.product_id,
    kind,
    venue_id: scope.venue_id ?? null,
    account_id: scope.account_id ?? null,
    mailbox_id: scope.mailbox_id ?? null,
    route: described.route,
    scope: described.scope,
    hold_minutes: row?.hold_minutes ?? standingLimits.default_hold_minutes,
    ends_at: endsAt,
    budget_cents: row?.budget_cents ?? 0,
  } as unknown as StandingRow;
  const under: Under = { row: asRow, caps, zone: await zoneOf(ctx.trx, ctx.orgId) };
  const before = await past(ctx, under);
  const ahead = await next(ctx, under, row?.id ?? null);
  // Of one that is stored, the drafts that it holds: a person gives it by these, and by no others.
  const picked =
    row === null
      ? await showExamples(
          ctx,
          await pickExamples(ctx, {
            product_id: asRow.product_id ?? '',
            venue_id: asRow.venue_id,
            account_id: asRow.account_id,
            mailbox_id: asRow.mailbox_id,
            read: readScope(kind, described.scope),
          }),
        )
      : await examplesOf(ctx, row);
  const days = Math.max(1, Math.ceil((endsAt.getTime() - ctx.now.getTime()) / day));
  const budget = await budgetFor(ctx, mostItems(caps, days, before.would_have_left, ahead.would_leave));
  return {
    ...scopeAnswer(kind, described.cap_ceiling),
    standing_approval_id: row?.id ?? null,
    sentence: described.sentence,
    scope_hash: described.fingerprint,
    fingerprint: shownHash(described.fingerprint),
    route: described.route as Preview['route'],
    scope: shownScope(described.scope),
    caps: capsOf(caps),
    same_scope:
      same === undefined ? null : { id: same.id, state: same.state as 'proposed' | 'active' | 'paused' },
    past: before,
    next: ahead,
    examples: await wholeExamples(ctx, picked),
    examples_missing: missingExamples(picked),
    budget_cents: budget.cents,
    budget_is_known: budget.is_known,
  };
}

/** What a kind covers and never covers, for every page that shows a scope. */
export function scopeAnswer(kind: StandingKind, ceiling: Preview['cap_ceiling']) {
  const { covers, never_covers, caps_count } = standingKind(kind);
  return { kind, covers, never_covers, caps_count, cap_ceiling: ceiling };
}
