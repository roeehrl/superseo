/** Sessions, hand-offs and their neighbours as rows and as answers. Chapter 27 section 16. */
import { taskHandoffTriesMost } from '@superseo/api-contract/manifest/machines/task';
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { Handoffs, BrowserSessions as Sessions } from '@superseo/db';
import type { Selectable } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type ActionLine, lastPage, readLog } from './action-log.ts';
import { keepingOf } from './keeping.ts';

export type SessionRow = Selectable<Sessions>;
export type HandoffRow = Selectable<Handoffs>;
export type FullSession = Wire<MainData<'browser.session_get'>>;
export type SessionLine = Wire<MainData<'browser.session_list'>['items'][number]>;
export type HandoffShown = Wire<MainData<'browser.handoff_open'>>;
type HandoffLine = Wire<MainData<'browser.handoff_list'>['items'][number]>;

/** The states in which the account's lock, or a place, may be held. */
export const liveStates = ['starting', 'running', 'handoff', 'closing'] as const;
export const isOver = (session: Pick<SessionRow, 'state'>): boolean =>
  ['finished', 'stopped', 'failed'].includes(session.state);

/** The session, for a caller who may see its product. A change locks it. */
export async function findSession(ctx: ReadContext, id: string, lock = false): Promise<SessionRow> {
  let query = ctx.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const session = await query.executeTakeFirst();
  if (session === undefined) throw refuse.notFound('browser session');
  ctx.inScope(session.product_id);
  return session;
}

/** The hand-off and its session, which holds the product. A change locks both, the session first. */
export async function findHandoff(
  ctx: ReadContext,
  id: string,
  lock = false,
): Promise<{ handoff: HandoffRow; session: SessionRow }> {
  const read = () =>
    ctx.trx.selectFrom('handoffs').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  const found = await read().executeTakeFirst();
  if (found === undefined) throw refuse.notFound('hand-off');
  const session = await findSession(ctx, found.session_id, lock);
  return { handoff: lock ? await read().forUpdate().executeTakeFirstOrThrow() : found, session };
}

/* ------------------------------------------------------------------------------------ their neighbours */

export const present = (values: readonly (string | null)[]) => [
  ...new Set(values.filter((value) => value !== null)),
];
export const byId = <Row extends { id: string }>(rows: readonly Row[]) =>
  new Map(rows.map((row) => [row.id, row]));

export const tasksOf = async ({ trx, orgId }: ReadContext, ids: string[]) =>
  byId(
    ids.length === 0
      ? []
      : await trx
          .selectFrom('tasks')
          .select(['id', 'title'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids)
          .execute(),
  );

export const accountsOf = async ({ trx, orgId }: ReadContext, ids: string[]) =>
  byId(
    ids.length === 0
      ? []
      : await trx
          .selectFrom('accounts')
          .select(['id', 'handle', 'label'])
          .where('org_id', '=', orgId)
          .where('id', 'in', ids)
          .execute(),
  );

/** The machines by their ids, as every record of a place names its own. */
export const runnersOf = async ({ trx, orgId }: ReadContext, ids: readonly (string | null)[]) => {
  const named = present(ids);
  return byId(
    named.length === 0
      ? []
      : await trx
          .selectFrom('runners')
          .select(['id', 'label', 'offline_since'])
          .where('org_id', '=', orgId)
          .where('id', 'in', named)
          .execute(),
  );
};

/* -------------------------------------------------------------------------------------------- hand-offs */

const refsOf = (handoff: HandoffRow): ActorRef[] => [
  { by: handoff.assigned_to },
  { by: handoff.assigned_by, via: handoff.assigned_via_login_id },
  { by: handoff.taken_by },
];
type Named = Awaited<ReturnType<typeof actorsOf>>;

function handoffWith(handoff: HandoffRow, named: Named): HandoffShown {
  const [assignee = {}, assigner = {}, taker = {}] = refsOf(handoff);
  return {
    id: handoff.id,
    session_id: handoff.session_id,
    reason: handoff.reason as HandoffShown['reason'],
    detail: handoff.detail,
    origin: handoff.origin,
    state: handoff.state as HandoffShown['state'],
    try_number: handoff.try_number,
    tries_most: taskHandoffTriesMost,
    opened_at: handoff.opened_at,
    lapses_at: handoff.lapses_at,
    reminded_at: handoff.reminded_at,
    assigned_to: named(assignee),
    assigned_by: named(assigner),
    assigned_at: handoff.assigned_at,
    taken_by: named(taker),
    taken_at: handoff.taken_at,
    ended_at: handoff.ended_at,
  };
}

export const showHandoff = async (ctx: ReadContext, handoff: HandoffRow): Promise<HandoffShown> =>
  handoffWith(handoff, await actorsOf(ctx, refsOf(handoff)));

/** Hand-offs in a list, each with what its session was doing. */
export async function showHandoffs(
  ctx: ReadContext,
  rows: readonly { handoff: HandoffRow; session: SessionRow }[],
): Promise<HandoffLine[]> {
  const named = await actorsOf(
    ctx,
    rows.flatMap(({ handoff }) => refsOf(handoff)),
  );
  const tasks = await tasksOf(ctx, present(rows.map(({ session }) => session.task_id)));
  const accounts = await accountsOf(ctx, present(rows.map(({ session }) => session.account_id)));
  return rows.map(({ handoff, session }) => ({
    ...handoffWith(handoff, named),
    product_id: session.product_id,
    task: tasks.get(session.task_id ?? '') ?? null,
    account: accounts.get(session.account_id ?? '') ?? null,
    place: session.place as HandoffLine['place'],
  }));
}

/* --------------------------------------------------------------------------------------------- sessions */

export async function showSessions(
  ctx: ReadContext,
  rows: readonly SessionRow[],
): Promise<(row: SessionRow) => SessionLine> {
  const ids = rows.map((row) => row.id);
  const tasks = await tasksOf(ctx, present(rows.map((row) => row.task_id)));
  const accounts = await accountsOf(ctx, present(rows.map((row) => row.account_id)));
  const runners = await runnersOf(
    ctx,
    rows.map((row) => row.runner_id),
  );
  const recordings =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('recordings')
          .select(['id', 'session_id', 'state', 'duration_ms', 'kept_until', 'ended_at'])
          .where('org_id', '=', ctx.orgId)
          .where('session_id', 'in', ids)
          .execute();
  const handoffs =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('handoffs')
          .selectAll()
          .distinctOn('session_id')
          .where('org_id', '=', ctx.orgId)
          .where('session_id', 'in', ids)
          .orderBy('session_id')
          .orderBy('opened_at', 'desc')
          .orderBy('id', 'desc')
          .execute();
  const named = await actorsOf(ctx, handoffs.flatMap(refsOf));
  const { keptUntil } = await keepingOf(ctx);
  const recordingOf = new Map(
    recordings.map((row) => [
      row.session_id,
      { id: row.id, state: row.state, duration_ms: row.duration_ms, kept_until: keptUntil(row) },
    ]),
  );
  const handoffOf = new Map(handoffs.map((handoff) => [handoff.session_id, handoff]));

  return (row) => {
    const handoff = handoffOf.get(row.id);
    const until = row.ended_at ?? ctx.now;
    return {
      id: row.id,
      kind: row.kind as SessionLine['kind'],
      state: row.state as SessionLine['state'],
      product_id: row.product_id,
      task: tasks.get(row.task_id ?? '') ?? null,
      account: accounts.get(row.account_id ?? '') ?? null,
      goal: row.goal,
      place: row.place as SessionLine['place'],
      runner: runners.get(row.runner_id ?? '') ?? null,
      runner_offline_since: row.runner_offline_since,
      waits_for: row.waits_for as SessionLine['waits_for'],
      start_after: row.start_after,
      queued_at: row.queued_at,
      running_at: row.running_at,
      ended_at: row.ended_at,
      duration_ms: row.running_at === null ? null : Math.max(0, until.getTime() - row.running_at.getTime()),
      ends_as: row.ends_as as SessionLine['ends_as'],
      end_reason: row.end_reason,
      needs_fresh_sign_in: row.needs_fresh_sign_in,
      step_count: row.step_count,
      blocked_count: row.blocked_count,
      cost_micros: row.cost_micros,
      recording: (recordingOf.get(row.id) ?? null) as SessionLine['recording'],
      handoff: handoff === undefined ? null : handoffWith(handoff, named),
    };
  };
}

const handsOn = (line: SessionLine): FullSession['hands'] => {
  if (line.state === 'running') return 'agent';
  return line.state === 'handoff' && line.handoff?.state === 'taken' ? 'person' : 'nobody';
};

/** What the page called the elements of the log is text from outside, by the number of the step. */
export function tellElements(ctx: ReadContext, session: SessionRow, lines: readonly ActionLine[]): void {
  const said = lines.filter(({ element }) => element !== null);
  if (said.length === 0) return;
  ctx.outside({
    from: 'the pages of this browser session',
    source: `browser_session:${session.id}`,
    read_at: said.at(-1)?.at ?? ctx.now,
    text: said.map(({ n, element }) => `Step ${n}: ${element}`).join('\n'),
  });
}

/** The page that the session is on, by its log. Null before its first step. */
export async function pageOf(ctx: ReadContext, session: SessionRow): Promise<string | null> {
  const recording = await ctx.trx
    .selectFrom('recordings')
    .select(['action_log', 'gaps'])
    .where('org_id', '=', ctx.orgId)
    .where('session_id', '=', session.id)
    .executeTakeFirst();
  return lastPage(readLog(recording).actions);
}

/** One session with its log, and the parameter of its screen. */
export async function showSession(ctx: ReadContext, session: SessionRow): Promise<FullSession> {
  const line = (await showSessions(ctx, [session]))(session);
  const recording = await ctx.trx
    .selectFrom('recordings')
    .select(['action_log', 'gaps', 'state', 'ended_at', 'kept_until'])
    .where('org_id', '=', ctx.orgId)
    .where('session_id', '=', session.id)
    .executeTakeFirst();
  const account =
    session.account_id === null
      ? undefined
      : await ctx.trx
          .selectFrom('accounts')
          .select('code_source')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', session.account_id)
          .executeTakeFirst();
  const opener = { by: session.opened_by, via: session.opened_via_login_id };
  const closer = { by: session.closed_by, via: session.closed_via_login_id };
  const named = await actorsOf(ctx, [opener, closer]);
  // One that was ended before it started was never closing.
  const closed_at =
    session.closing_at ?? (closer.by === null && closer.via === null ? null : session.ended_at);
  const { logIsKept } = await keepingOf(ctx);
  const { actions, gaps } = readLog(recording !== undefined && logIsKept(recording) ? recording : undefined);
  tellElements(ctx, session, actions);
  ctx.show({ session: session.id });
  return {
    ...line,
    allow_list: session.allow_list,
    approval_id: session.approval_id,
    run_id: session.run_id,
    code_source: (account?.code_source ?? null) as FullSession['code_source'],
    deadline_at: session.deadline_at,
    last_progress_at: session.last_progress_at,
    hands: handsOn(line),
    opened: { by: named(opener), at: session.created_at },
    closed: closed_at === null ? null : { by: named(closer), at: closed_at },
    challenge_count: session.challenge_count,
    codes_entered: {
      from_authenticator: session.codes_from_authenticator,
      from_mailbox: session.codes_from_mailbox,
    },
    actions: actions.map(({ element: _element, once: _once, ...action }) => action),
    gaps,
  };
}

/** The row as it is after a change. */
export async function sessionNow(ctx: WriteContext, id: string): Promise<FullSession> {
  return showSession(ctx, await findSession(ctx, id));
}
