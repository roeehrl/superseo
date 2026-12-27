/**
 * A round while it runs: what is left of it, how a run ends, and what ends the round before its last run. Chapter 10
 * section 4.2, chapter 21 section 18. Whoever writes here holds the row of the round, so that two engines that end a
 * run in the same moment count one after the other.
 */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { PortCall } from '@superseo/api-contract/ports';
import type { SampleRounds, Trx } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { WholePorts } from '../api.ts';
import type { FailedReason } from '../sampling/engine.ts';

export type OrgCall = PortCall<Trx>;
export type Round = Selectable<SampleRounds>;
export interface Machines {
  readonly ports: Pick<WholePorts, 'machines'>;
}

export const minute = 60_000;
export const hour = 60 * minute;
export const orgOf = ({ orgId }: Pick<OrgCall, 'orgId'>): string => {
  if (orgId === null) throw new Error('A round belongs to an organization');
  return orgId;
};

export const closeKey = (roundId: string): string => `sample.round_close:${roundId}`;
export const closesAtLatest = ({ opened_at, opens_at }: Pick<Round, 'opened_at' | 'opens_at'>): Date =>
  new Date((opened_at ?? opens_at).getTime() + answerSampling.round_closes_at_latest_hours * hour);

/** The round, held until this transaction ends. */
export const holdRound = (call: OrgCall, id: string): Promise<Round | undefined> =>
  call.trx
    .selectFrom('sample_rounds')
    .selectAll()
    .where('org_id', '=', orgOf(call))
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();

export interface Counts {
  readonly planned: number;
  readonly read: number;
  readonly failed: number;
  readonly cost_micros: number;
  /** Runs that are still to be asked. */
  readonly left: number;
  /** Answers whose names nobody has read yet. */
  readonly unread: number;
  readonly last_asked_at: Date | null;
}

export async function countRuns(call: OrgCall, roundId: string): Promise<Counts> {
  const { rows } = await sql<Omit<Counts, 'cost_micros'> & { cost_micros: string }>`
    select count(*)::integer as planned, count(*) filter (where state = 'ok')::integer as read,
      count(*) filter (where state = 'failed')::integer as failed, coalesce(sum(cost_micros), 0) as cost_micros,
      count(*) filter (where state in ('planned', 'retrying'))::integer as "left",
      count(*) filter (where state = 'ok' and reader_version is null)::integer as unread,
      max(asked_at) as last_asked_at
    from samples where org_id = ${orgOf(call)} and round_id = ${roundId} and kind = 'ai_answer'`.execute(
    call.trx,
  );
  const [row] = rows;
  if (row === undefined) throw new Error('A count has no row');
  return { ...row, cost_micros: Number(row.cost_micros) };
}

const shownOf = ({ read, failed, cost_micros }: Counts) => ({ read, failed, cost_micros });

/** Brings the counts of the round up to date, and has it closed once nothing of it is left to ask. */
export async function settle(call: OrgCall, round: Pick<Round, 'id' | 'state'>): Promise<Counts> {
  const counts = await countRuns(call, round.id);
  await call.trx
    .updateTable('sample_rounds')
    .set(shownOf(counts))
    .where('org_id', '=', orgOf(call))
    .where('id', '=', round.id)
    .execute();
  // A round that has ended counts what was read late, and its shares are computed again.
  if (counts.left === 0 || round.state !== 'open') {
    await call.enqueue({
      kind: 'sample.round_close',
      payload: { round_id: round.id },
      key: closeKey(round.id),
      run_at: call.clock.now(),
    });
  }
  return counts;
}

/** Why a round ended part-way. */
export type StopReason =
  'not_released' | 'budget' | 'product_paused' | 'product_archived' | 'browser_off' | 'set_ends';

/** What was read stays and is counted. What was not asked yet stays planned, and nobody asks it any more. */
export async function stopRound(
  call: OrgCall,
  { ports }: Machines,
  round: Round,
  reason: StopReason,
): Promise<void> {
  const counts = await countRuns(call, round.id);
  await ports.machines.transition(call, {
    table: 'sample_rounds',
    id: round.id,
    to: 'stopped',
    set: { ...shownOf(counts), state_reason: reason },
  });
  await call.enqueue({
    kind: 'sample.round_close',
    payload: { round_id: round.id },
    key: closeKey(round.id),
    run_at: call.clock.now(),
  });
}

/** Ends runs that nobody will ask any more. A run passes through its second try, as its machine has it. */
export async function failRuns(
  call: OrgCall,
  { ports }: Machines,
  runs: readonly { readonly id: string; readonly state: string }[],
  reason: FailedReason,
  set: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  for (const { id, state } of runs) {
    const change = { table: 'samples', id, set: { ...set, failed_reason: reason } } as const;
    if (state === 'planned') await ports.machines.transition(call, { ...change, to: 'retrying' });
    await ports.machines.transition(call, { ...change, to: 'failed' });
  }
}

export const runsLeft = (call: OrgCall, roundId: string, engine?: string) =>
  call.trx
    .selectFrom('samples')
    .select(['id', 'state'])
    .where('org_id', '=', orgOf(call))
    .where('round_id', '=', roundId)
    .where('state', 'in', ['planned', 'retrying'])
    .$if(engine !== undefined, (query) => query.where('engine', '=', engine ?? ''))
    .orderBy('id')
    .execute();

/** Leaves an engine out of the rest of the round, with the reason beside its name. */
export async function leaveOut(
  call: OrgCall,
  machines: Machines,
  round: Round,
  engine: string,
  { reason, failed }: { readonly reason: string; readonly failed: FailedReason },
): Promise<void> {
  await call.trx
    .updateTable('sample_rounds')
    .set({
      skipped_engines: sql`skipped_engines || jsonb_build_object(${engine}::text, ${reason}::text)`,
    })
    .where('org_id', '=', orgOf(call))
    .where('id', '=', round.id)
    .execute();
  await failRuns(call, machines, await runsLeft(call, round.id, engine), failed);
}
