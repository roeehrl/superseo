/**
 * What a run of the Listener said of its conversations. Chapter 13 section 5.1, step 6: the run queues what is over
 * the bar by itself, and every other score is stored here, with its reasons and its risks. A person sees one under
 * 0.5 only when they ask for it, and one with a blocking risk with the risk beside it.
 */
import { reasonsShape, risksShape } from '@superseo/api/domain/venues/opportunities';
import type { PortCall } from '@superseo/api-contract/ports';
import { type JsonArray, json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { type EventConsumer, jobCall } from '../api.ts';
import { defineConsumer } from '../define.ts';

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
      }),
    ),
  }),
});

async function keepScores(call: PortCall<Trx>, runId: string): Promise<void> {
  const { trx, orgId, clock } = call;
  // Those that the run queued have their score, and an event that comes twice finds none.
  const waiting = await trx
    .selectFrom('opportunities')
    .select(['id', 'kind'])
    .where('org_id', '=', orgId)
    .where('scored_run_id', '=', runId)
    .where('scored_at', 'is', null)
    .forUpdate()
    .execute();
  if (waiting.length === 0) return;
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
  if (!scores.success) return;
  const byId = new Map(scores.data.value.opportunities.map((one) => [one.opportunity_id, one]));
  for (const { id, kind } of waiting) {
    const score = byId.get(id);
    if (score === undefined) continue;
    await trx
      .updateTable('opportunities')
      .set({
        // An issue on a repository of the product stays one, whatever is asked in it.
        kind: kind ?? score.kind,
        fit: score.fit.toFixed(2),
        reasons: json(score.reasons as unknown as JsonArray),
        risks: json(score.risks as unknown as JsonArray),
        scored_at: clock.now(),
        ...(score.route === null ? {} : { route: score.route }),
        ...(score.text_tier === null ? {} : { text_tier: score.text_tier }),
      })
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .execute();
  }
}

export default defineConsumer(
  ({ jobs, clock, ids }): EventConsumer => ({
    name: 'listening',
    async take(trx, orgId, events) {
      if (orgId === null) return;
      const call = jobCall({ trx, jobKind: 'event.dispatch', orgId, clock, ids, jobs });
      for (const event of events) {
        if (event.name === 'run.done') await keepScores(call, event.record_id);
      }
    },
  }),
);
