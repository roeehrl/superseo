/** The recordings of sessions as rows and as answers. Chapter 24 section 10 and chapter 27 section 16. */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { Recordings } from '@superseo/db';
import type { Selectable } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { keepingOf } from './keeping.ts';
import { accountsOf, findSession, present, runnersOf, type SessionRow, tasksOf } from './records.ts';

export type RecordingRow = Selectable<Recordings>;
export type RecordingLine = Wire<MainData<'browser.recording_list'>['items'][number]>;
type Hold = Wire<MainData<'browser.recording_get'>['holds'][number]>;

/** The recording and its session, which holds the product. A change locks the recording. */
export async function findRecording(
  ctx: ReadContext,
  id: string,
  lock = false,
): Promise<{ recording: RecordingRow; session: SessionRow }> {
  let query = ctx.trx
    .selectFrom('recordings')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const recording = await query.executeTakeFirst();
  if (recording === undefined) throw refuse.notFound('recording');
  return { recording, session: await findSession(ctx, recording.session_id) };
}

const deleterOf = (row: RecordingRow): ActorRef => ({ by: row.deleted_by, via: row.deleted_via_login_id });
const count = (value: unknown): number | null => (value === null ? null : Number(value));

export async function showRecordings(
  ctx: ReadContext,
  rows: readonly { recording: RecordingRow; session: SessionRow }[],
): Promise<RecordingLine[]> {
  const recordings = rows.map(({ recording }) => recording);
  const sessions = rows.map(({ session }) => session);
  const named = await actorsOf(ctx, recordings.map(deleterOf));
  const tasks = await tasksOf(ctx, present(sessions.map((session) => session.task_id)));
  const accounts = await accountsOf(ctx, present(sessions.map((session) => session.account_id)));
  const runners = await runnersOf(
    ctx,
    recordings.map((recording) => recording.runner_id),
  );
  const { keptUntil, isKept } = await keepingOf(ctx);
  return rows.map(({ recording, session }) => ({
    id: recording.id,
    state: recording.state as RecordingLine['state'],
    duration_ms: count(recording.duration_ms),
    kept_until: keptUntil(recording),
    session_id: session.id,
    place: recording.place as RecordingLine['place'],
    runner: runners.get(recording.runner_id ?? '') ?? null,
    size_bytes: count(recording.size_bytes),
    started_at: recording.started_at,
    ended_at: recording.ended_at,
    deleted_at: recording.deleted_at,
    deleted_by: named(deleterOf(recording)),
    is_kept: isKept(recording),
    kind: session.kind as RecordingLine['kind'],
    goal: session.goal,
    product_id: session.product_id,
    task: tasks.get(session.task_id ?? '') ?? null,
    account: accounts.get(session.account_id ?? '') ?? null,
  }));
}

/** The times in which the session was held, in their order. */
export async function holdsOf(ctx: ReadContext, sessionId: string): Promise<Hold[]> {
  const rows = await ctx.trx
    .selectFrom('handoffs')
    .select(['id', 'reason', 'state', 'opened_at', 'taken_by', 'taken_at', 'ended_at'])
    .where('org_id', '=', ctx.orgId)
    .where('session_id', '=', sessionId)
    .orderBy('opened_at')
    .orderBy('id')
    .execute();
  const named = await actorsOf(
    ctx,
    rows.map(({ taken_by }) => ({ by: taken_by })),
  );
  return rows.map((row) => ({
    handoff_id: row.id,
    reason: row.reason as Hold['reason'],
    state: row.state as Hold['state'],
    from: row.opened_at,
    taken_by: named({ by: row.taken_by }),
    taken_at: row.taken_at,
    until: row.ended_at,
  }));
}
