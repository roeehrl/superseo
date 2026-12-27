/**
 * What a run of the Listener said of its conversations. Chapter 13 section 5.1, step 6: the run queues what is over
 * the bar by itself, and every other score is stored here, with its reasons and its risks. A person sees one under
 * 0.5 only when they ask for it, and one with a blocking risk with the risk beside it. `opportunity.found` is written
 * with the score (chapter 21 section 25.1), once for each conversation.
 *
 * A run that failed is tried once more as a run of its own, and the conversations go over to that one. What the last
 * try left without a score is handed to another run, a few times. Then the row says so, and a person decides.
 */
import { reasonsShape, risksShape } from '@superseo/api/domain/venues/opportunities';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonArray, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';
import { minute } from './polls.ts';

/** The form of the scores in `packages/agents/src/types/listener`. */
const scoresShape = z.object({
  value: z.object({
    opportunities: z.array(
      z.object({
        opportunity_id: z.uuid(),
        kind: z.enum(['question', 'comparison', 'complaint', 'launch_thread']),
        fit: z.number().min(0).max(1),
        reasons: reasonsShape,
        risks: risksShape,
        route: z.enum(['api', 'browser', 'by_hand', 'pull_request', 'none']).nullable(),
        text_tier: z.enum(['brief_only', 'assisted_draft', 'draft_ok']).nullable(),
        missing_fact: z.string().nullable().default(null),
      }),
    ),
  }),
});
type Score = z.output<typeof scoresShape>['value']['opportunities'][number];

/** So many runs are given one conversation. The second try of a run that failed is a part of the first. */
const handedMost = 3;
const againAfterMs = 10 * minute;
const unscored = 'The Listener could not score it, so a person decides.';

type OrgCall = PortCall<Trx> & { readonly orgId: string };
interface Log {
  info(about: object, words: string): void;
}

/** What the run answered. A run that failed, or whose answer has another form, answered nothing. */
async function scoresOf({ trx, orgId }: OrgCall, runId: string): Promise<readonly Score[]> {
  const result = await trx
    .selectFrom('run_content')
    .select('content')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('direction', '=', 'output')
    .where('kind', '=', 'result')
    .where('is_shadow', '=', false)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const scores = scoresShape.safeParse(result?.content);
  return scores.success ? scores.data.value.opportunities : [];
}

/** Once for each: the operation that adds one, and the jobs that store issues and replies, wrote it already. */
async function sayFound(call: OrgCall, row: { id: string; product_id: string; state: string }) {
  const before = await call.trx
    .selectFrom('events')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('record_kind', '=', 'opportunity')
    .where('record_id', '=', row.id)
    .where('name', '=', 'opportunity.found')
    .limit(1)
    .executeTakeFirst();
  if (before !== undefined) return;
  await call.emit({
    name: 'opportunity.found',
    record: { kind: 'opportunity', id: row.id },
    product_id: row.product_id,
    state_after: row.state,
  });
}

/**
 * By the ids that the run answered, and not by the mark on the rows: a person may try a run again after its
 * conversations were given to another one, and whichever scores one first is right.
 */
async function keepScores(call: OrgCall, runId: string, productId: string | null): Promise<void> {
  const { trx, orgId, clock } = call;
  const byId = new Map((await scoresOf(call, runId)).map((one) => [one.opportunity_id, one]));
  if (byId.size === 0 || productId === null) return;
  const rows = await trx
    .selectFrom('opportunities')
    .select(['id', 'product_id', 'kind', 'state', 'scored_at', 'scored_run_id'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('id', 'in', [...byId.keys()])
    .orderBy('id')
    .forUpdate()
    .execute();
  for (const row of rows) {
    const score = byId.get(row.id);
    if (score === undefined) continue;
    if (row.scored_at === null) {
      await trx
        .updateTable('opportunities')
        .set({
          // An issue on a repository of the product stays one, whatever is asked in it.
          kind: row.kind ?? score.kind,
          fit: score.fit.toFixed(2),
          reasons: json(score.reasons as unknown as JsonArray),
          risks: json(score.risks as unknown as JsonArray),
          scored_at: clock.now(),
          scored_run_id: runId,
          ...(score.route === null ? {} : { route: score.route }),
          ...(score.text_tier === null ? {} : { text_tier: score.text_tier }),
          missing_fact:
            score.missing_fact !== null && score.missing_fact.trim() !== '' ? score.missing_fact : null,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', row.id)
        .execute();
      if (row.state === 'new') await sayFound(call, row);
    } else if (row.scored_run_id === runId && row.state === 'queued') {
      // The run queued it itself, and its score was stored with that.
      await sayFound(call, row);
    }
  }
}

/** How many runs each was given to. The copies of a run are left out: they are the same try. */
async function handedTo({ trx, orgId }: OrgCall, productId: string, ids: readonly string[]) {
  const { rows } = await sql<{ id: string; runs: number }>`
    select one ->> 'opportunity_id' as id, count(distinct r.id)::int as runs
    from runs r
      join run_content c on c.org_id = r.org_id and c.run_id = r.id and c.kind = 'job' and not c.is_shadow
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(c.content #> '{request,brief,candidates}') = 'array'
          then c.content #> '{request,brief,candidates}' else '[]'::jsonb end) one
    where r.org_id = ${orgId} and r.product_id = ${productId} and r.agent_type = 'listener'
      and r.source_kind is null and one ->> 'opportunity_id' = any(${sql.val([...ids])}::text[])
      and r.created_at >= (select min(o.created_at) from opportunities o
        where o.org_id = ${orgId} and o.id = any(${sql.val([...ids])}::uuid[]))
    group by 1`.execute(trx);
  return new Map(rows.map(({ id, runs }) => [id, runs]));
}

/** What a run that ended for good left without a score. */
async function release(call: OrgCall, runId: string, log: Log): Promise<void> {
  const { trx, orgId, clock } = call;
  const left = await trx
    .selectFrom('opportunities')
    .select(['id', 'product_id', 'risks'])
    .where('org_id', '=', orgId)
    .where('scored_run_id', '=', runId)
    .where('scored_at', 'is', null)
    .where('state', '=', 'new')
    .orderBy('id')
    .forUpdate()
    .execute();
  const [first] = left;
  if (first === undefined) return;
  const runs = await handedTo(
    call,
    first.product_id,
    left.map(({ id }) => id),
  );
  for (const { id, risks } of left) {
    const isOver = (runs.get(id) ?? handedMost) >= handedMost;
    const known = risksShape.parse(risks);
    if (isOver) {
      log.info({ opportunity_id: id, run_id: runId }, unscored);
      // It keeps the mark of its last run, so that nothing hands it over any more.
      if (known.some(({ risk }) => risk === unscored)) continue;
    }
    await trx
      .updateTable('opportunities')
      .set(
        isOver
          ? { risks: json([...known, { risk: unscored, is_blocking: false }] as unknown as JsonArray) }
          : { scored_run_id: null },
      )
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
    if (isOver) continue;
    await call.enqueue({
      kind: 'listen.conversation',
      payload: { opportunity_id: id },
      key: `listen.conversation:${id}`,
      run_at: new Date(clock.now().getTime() + againAfterMs),
    });
  }
}

const runEnds: ReadonlySet<string> = new Set(['run.done', 'run.failed', 'run.stopped', 'run.stopped_budget']);

async function takeEnd(call: OrgCall, runId: string, log: Log): Promise<void> {
  const { trx, orgId } = call;
  const run = await trx
    .selectFrom('runs')
    .select(['agent_type', 'product_id', 'source_kind', 'state'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  // A replay and a fork are a person's experiments, and change no record.
  if (run?.agent_type !== 'listener' || run.source_kind === 'replay' || run.source_kind === 'fork') return;
  if (run.state === 'done') await keepScores(call, runId, run.product_id);
  if (run.state === 'failed') {
    const again = await trx
      .selectFrom('runs')
      .select('id')
      .where('org_id', '=', orgId)
      .where('source_run_id', '=', runId)
      .where('source_kind', '=', 'retry')
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (again !== undefined) {
      await trx
        .updateTable('opportunities')
        .set({ scored_run_id: again.id })
        .where('org_id', '=', orgId)
        .where('scored_run_id', '=', runId)
        .where('scored_at', 'is', null)
        .execute();
      return;
    }
  }
  await release(call, runId, log);
}

export default defineConsumer(
  ({ jobs, clock, ids, log }): EventConsumer => ({
    name: 'listening',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call: OrgCall = {
        ...jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs }),
        orgId,
      };
      for (const { name, record_id } of events) {
        if (runEnds.has(name)) await takeEnd(call, record_id, log);
      }
    },
  }),
);
