/** `run.activity`: the chart over `Runs`. Chapter 18 section 6.1, chapter 20. Counts only. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/run';
import { sql } from 'kysely';
import { mainPart } from '../../../declare.ts';
import type { RunAgentType } from '../../../domain/runs/rows.ts';
import { waitOf, waitsForAPerson } from '../../../domain/runs/waits.ts';
import { mustBeThere } from '../../../named.ts';

const minuteMs = 60_000;
const usualRangeMs = 120 * minuteMs;
const longestRangeMs = 92 * 24 * 60 * minuteMs;
/** What a chart can draw. A shorter interval over a longer range is refused. */
const mostIntervals = 750;
const mostMarks = 500;
/** The lengths to choose from, and how many intervals a chosen one makes at the most. */
const lengths = [5, 10, 15, 30, 60, 180, 360, 720, 1440];
const usualIntervals = 100;

type Mark = 'approval' | 'handoff' | 'question' | 'post_by_hand' | 'budget' | 'failed';

export const activity = mainPart(contracts, {
  'run.activity': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { trx, orgId, now } = ctx;
      const to = input.to === undefined ? now : new Date(input.to);
      const from = input.from === undefined ? new Date(to.getTime() - usualRangeMs) : new Date(input.from);
      const range = to.getTime() - from.getTime();
      if (range <= 0) throw refuse.invalid('from', 'The range begins before it ends.');
      if (range > longestRangeMs) throw refuse.invalid('from', 'The range is 92 days at the most.');
      const minutes =
        input.interval_minutes ??
        lengths.find((length) => range / (length * minuteMs) <= usualIntervals) ??
        1440;
      const lengthMs = minutes * minuteMs;
      const count = Math.ceil(range / lengthMs);
      if (count > mostIntervals) {
        throw refuse.invalid(
          'interval_minutes',
          `This range has ${count} intervals. ${mostIntervals} is the most.`,
        );
      }
      const productId = input.product_id ?? ctx.productId;
      const ofProduct = productId === null ? sql`true` : sql`r.product_id = ${productId}`;

      const steps = await sql<{ at: number; tool_calls: string; model_calls: string; steps: string }>`
        select floor(extract(epoch from s.created_at - ${from}::timestamptz) * 1000 / ${lengthMs})::int as at,
          count(*) filter (where s.kind in ('tool_call', 'handoff')) as tool_calls,
          count(*) filter (where s.kind = 'model_call') as model_calls, count(*) as steps
        from run_steps s join runs r on r.org_id = s.org_id and r.id = s.run_id
        where s.org_id = ${orgId} and s.created_at >= ${from} and s.created_at < ${to} and ${ofProduct}
        group by 1`.execute(trx);
      const byPlace = new Map(steps.rows.map((row) => [row.at, row]));
      const intervals = Array.from({ length: count }, (_, place) => ({
        at: new Date(from.getTime() + place * lengthMs).toISOString(),
        tool_calls: Number(byPlace.get(place)?.tool_calls ?? 0),
        model_calls: Number(byPlace.get(place)?.model_calls ?? 0),
      }));

      const waits = await sql<{ at: Date; run_id: string; agent_type: RunAgentType; waits_for: unknown }>`
        select s.created_at as at, s.run_id, r.agent_type, s.waits_for
        from run_steps s join runs r on r.org_id = s.org_id and r.id = s.run_id
        where s.org_id = ${orgId} and s.kind = 'wait' and s.created_at >= ${from} and s.created_at < ${to}
          and ${waitsForAPerson(sql.ref('s.waits_for'))} and ${ofProduct}
        order by s.created_at desc limit ${mostMarks + 1}`.execute(trx);
      const ends = await sql<{ at: Date; run_id: string; agent_type: RunAgentType; state: string }>`
        select r.finished_at as at, r.id as run_id, r.agent_type, r.state from runs r
        where r.org_id = ${orgId} and r.state in ('failed', 'stopped_budget')
          and r.finished_at >= ${from} and r.finished_at < ${to} and ${ofProduct}
        order by r.finished_at desc limit ${mostMarks + 1}`.execute(trx);
      const marks = [
        ...waits.rows.flatMap(({ at, run_id, agent_type, waits_for }) => {
          const kind = waitOf(waits_for, at, null)?.for;
          return kind === undefined ? [] : [{ at, run_id, agent_type, mark: kind as Mark }];
        }),
        ...ends.rows.map(({ at, run_id, agent_type, state }) => ({
          at,
          run_id,
          agent_type,
          mark: (state === 'failed' ? 'failed' : 'budget') as Mark,
        })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());

      const [total] = (
        await sql<{ runs: string }>`
          select count(*) as runs from runs r
            where r.org_id = ${orgId} and r.created_at >= ${from} and r.created_at < ${to} and ${ofProduct}`.execute(
          trx,
        )
      ).rows;
      const [spent] = (
        await sql<{ cost: string }>`
          select coalesce(sum(c.cost_micros), 0) as cost from model_calls c
            join runs r on r.org_id = c.org_id and r.id = c.run_id
            where c.org_id = ${orgId} and not c.is_shadow and c.created_at >= ${from} and c.created_at < ${to}
              and ${ofProduct}`.execute(trx)
      ).rows;
      return {
        from,
        to,
        interval_minutes: minutes,
        intervals,
        marks: marks.slice(-mostMarks),
        marks_cut: marks.length > mostMarks,
        total: {
          runs: Number(total?.runs ?? 0),
          steps: steps.rows.reduce((sum, row) => sum + Number(row.steps), 0),
          model_calls: steps.rows.reduce((sum, row) => sum + Number(row.model_calls), 0),
          cost_micros: Number(spent?.cost ?? 0),
        },
      };
    },
  },
});
