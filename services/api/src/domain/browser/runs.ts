/**
 * The run that works a session, and what it cost. An Operator is given its session in what it is asked, so the run
 * says whose session it is, whoever started it (22 section 14). `BrowserSession` shows each step with its cost and
 * the cost so far (18b section 6.3).
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { readWholeLog } from './action-log.ts';

/** The session that the run was given to work in: a part of what it was asked. `run` is the row of the run. */
export const sessionOfRun: RawBuilder<string | null> = sql`(
  select asked.content #>> '{request,brief,session_id}' from run_content asked
    where asked.org_id = run.org_id and asked.run_id = run.id and asked.step_id is null
      and asked.kind = 'job' and not asked.is_shadow and asked.content ? 'request' limit 1)`;

/**
 * Names the run in each session that has not ended: the newest that was given it. A replay is none, because it reaches
 * nothing outside. A session that an operation has locked is left for the next look.
 */
export async function noteRuns({ trx, orgId }: Pick<PortCall<Trx>, 'trx' | 'orgId'>): Promise<void> {
  await sql`
    with live as (
      select id, created_at from browser_sessions
      where org_id = ${orgId} and state in ('queued', 'starting', 'running', 'handoff', 'closing')
      for update skip locked),
    given as (
      select distinct on (session_id) session_id, run_id from (
        select ${sessionOfRun} as session_id, run.id as run_id, run.created_at from runs run
        where run.org_id = ${orgId} and run.agent_type = 'operator' and run.source_kind is distinct from 'replay'
          and run.created_at >= (select min(created_at) from live)) as asked
      where session_id is not null order by session_id, created_at desc, run_id)
    update browser_sessions session set run_id = given.run_id from live join given on given.session_id = live.id::text
    where session.org_id = ${orgId} and session.id = live.id
      and session.run_id is distinct from given.run_id`.execute(trx);
}

/** What all the runs of the session have spent on models so far. */
async function spentOn(trx: Trx, orgId: string, sessionId: string): Promise<number> {
  const { rows } = await sql<{ spent: string }>`
    select coalesce(sum(run.spent_micros), 0)::text as spent from runs run
    where run.org_id = ${orgId} and run.agent_type = 'operator'
      and run.created_at >= (select created_at from browser_sessions where org_id = ${orgId} and id = ${sessionId})
      and ${sessionOfRun} = ${sessionId}`.execute(trx);
  return Number(rows[0]?.spent ?? 0);
}

/**
 * Brings the costs of the session up to date. What was spent since the line before it is what this step cost: the
 * Operator thought, asked for the step, and waits for it now. A write has several lines, and the first of them has
 * the cost. Without a step only the session's own cost follows.
 */
export async function noteCosts(
  { trx, orgId: org }: Pick<PortCall<Trx>, 'trx' | 'orgId'>,
  sessionId: string,
  step: number | null = null,
): Promise<void> {
  const orgId = org ?? '';
  const spent = await spentOn(trx, orgId, sessionId);
  if (spent === 0) return;
  await trx
    .updateTable('browser_sessions')
    .set({ cost_micros: spent })
    .where('org_id', '=', orgId)
    .where('id', '=', sessionId)
    .where('cost_micros', '<', String(spent) as never)
    .execute();
  if (step === null) return;
  const row = await trx
    .selectFrom('recordings')
    .select(['id', 'action_log', 'gaps'])
    .where('org_id', '=', orgId)
    .where('session_id', '=', sessionId)
    .where('state', '<>', 'deleted')
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return;
  const { actions } = readWholeLog(row);
  const more = spent - actions.reduce((sum, { cost_micros }) => sum + cost_micros, 0);
  if (more <= 0 || !actions.some(({ n, by }) => n === step && by === 'agent')) return;
  const next = actions.map((line) =>
    line.n === step ? { ...line, cost_micros: line.cost_micros + more } : line,
  );
  await trx
    .updateTable('recordings')
    .set({ action_log: json(next as unknown as JsonObject[]) })
    .where('org_id', '=', orgId)
    .where('id', '=', row.id)
    .execute();
}
