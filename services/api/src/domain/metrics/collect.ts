/** Asking for one run of a collector now. The job makes the run: a change reads nothing outside. */
import { job as jobEntry } from '@superseo/api-contract/manifest/jobs';
import { refuse } from '@superseo/api-contract/ops';
import type { CollectorRuns } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { collectorOf } from '../machines/finders.ts';
import { connectionsOf, isUsable, needsConnection, providerName, type SourceRecord } from './sources.ts';

const accountOf = ({ settings }: SourceRecord): string | null => {
  const account = (settings as { account_id?: unknown }).account_id;
  return typeof account === 'string' ? account : null;
};

/** The connection of a source has to work before anything is asked of it. */
export async function checkConnection(ctx: WriteContext, source: SourceRecord): Promise<void> {
  if (!needsConnection(source.source) && source.connection_id === null) return;
  const connection =
    source.connection_id === null
      ? undefined
      : (await connectionsOf(ctx, [source.connection_id])).get(source.connection_id);
  if (connection === undefined) {
    throw refuse.state('not connected', 'Connect its provider first.', 'connection.connect');
  }
  if (connection.state === 'paused') {
    throw refuse.state('paused', `${providerName(connection.provider)} is paused.`, 'connection.resume');
  }
  if (!isUsable(connection.state)) {
    throw refuse.state(
      connection.state,
      `${providerName(connection.provider)} has to be connected again.`,
      'connection.reconnect',
    );
  }
}

/** Refuses a second request while one waits or runs. */
export async function checkNoRun(ctx: WriteContext, sourceId: string): Promise<void> {
  const open = await ctx.trx
    .selectFrom('collector_runs')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('metric_source_id', '=', sourceId)
    .where('state', 'in', ['queued', 'running'])
    .limit(1)
    .executeTakeFirst();
  if (open !== undefined) {
    throw refuse.state(open.state, 'A run of this source is on its way already.', 'metric.runs');
  }
}

/** Writes the run that was asked for and queues its job, by the key and in the queue of the schedule. */
export async function startRun(ctx: WriteContext, source: SourceRecord): Promise<Selectable<CollectorRuns>> {
  const kind = collectorOf(source.source);
  if (kind === null) throw refuse.state('not collected', 'This source is not read by a collector.');
  const account_id = accountOf(source);
  const takesAccount = (jobEntry(kind).payload as readonly string[]).includes('account_id');
  if (takesAccount && account_id === null) {
    throw refuse.state(
      'no account',
      'Name the account that is signed in there, with account_id.',
      'metric.source_set',
    );
  }
  const run = await ctx.trx
    .insertInto('collector_runs')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id: source.product_id,
      metric_source_id: source.id,
      state: 'queued',
      requested_by: ctx.who.membership_id,
      requested_via_login_id: ctx.who.login_id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const key = `${kind}:${source.id}`;
  await ctx.enqueue({
    kind,
    payload: { metric_source_id: source.id, ...(takesAccount ? { account_id } : {}) },
    key,
    ...(takesAccount ? { queue: `account:${account_id}` } : {}),
  });
  // If a failed scheduled try is waiting out its backoff, run it now without resetting its attempts.
  // Route tests that fake the queue port without prepareQueue() do not install app.queue_wake.
  const hasWake = await sql<{ exists: boolean }>`
    select to_regprocedure('app.queue_wake(text, text)') is not null as exists`.execute(ctx.trx);
  if (hasWake.rows[0]?.exists) {
    await sql`select app.queue_wake(${kind}::text, ${key}::text)`.execute(ctx.trx);
  }
  return run;
}
