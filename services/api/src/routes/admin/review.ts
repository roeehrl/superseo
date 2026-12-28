import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/review';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import {
  approve,
  diffOfProposal,
  findProposal,
  itemIdsOf,
  nextResearch,
  reject,
  rollBack,
  type StoredProposal,
  showProposal,
  showProposalRows,
  sourceInSql,
  waitingStates,
  wouldApprove,
  wouldRollBack,
} from '../../domain/knowledge/index.ts';
import { pageIn, readPlaceIn } from '../../domain/venues/index.ts';

const place = z.tuple([z.iso.datetime(), z.uuid()]);
const day = 86_400_000;

async function readCounts(ctx: ReadContext) {
  const since = new Date(ctx.now.getTime() - 28 * day);
  const { rows } = await sql<{
    all: number;
    research: number;
    results: number;
    dated: number;
    admin: number;
    approved: number;
    rejected: number;
    rolled_back: number;
  }>`
    with ledger as (
      select l.state, l.decided_at, l.rolled_back_at, ${sourceInSql} as source,
        l.state = any (${[...waitingStates]}::text[]) as waits
      from learning_proposals l where l.org_id is null
    )
    select count(*) filter (where waits)::int as all,
      count(*) filter (where waits and source = 'research')::int as research,
      count(*) filter (where waits and source = 'results')::int as results,
      count(*) filter (where waits and source = 'dated')::int as dated,
      count(*) filter (where waits and source = 'admin')::int as admin,
      count(*) filter (where state = 'approved' and decided_at >= ${since})::int as approved,
      count(*) filter (where state = 'rejected' and decided_at >= ${since})::int as rejected,
      count(*) filter (where state = 'rolled_back' and rolled_back_at >= ${since})::int as rolled_back
    from ledger`.execute(ctx.trx);
  if (rows[0] === undefined) throw new Error('A count answers one row');
  const { approved, rejected, rolled_back, ...waiting } = rows[0];
  return { waiting, decided: { approved, rejected, rolled_back } };
}

export default adminRoutes(contracts, {
  'review.list': {
    async run(ctx, { view, source, knowledge_item_id, limit, cursor }) {
      const isQueue = view === 'waiting';
      const after = readPlaceIn(place, cursor);
      const at = isQueue
        ? sql`l.created_at`
        : sql`coalesce(l.rolled_back_at, l.decided_at, l.expires_at, l.created_at)`;
      const { rows } = await sql<StoredProposal & { place_at: Date }>`
        select l.*, ${at} as place_at from learning_proposals l
        where l.org_id is null and (l.state = any (${[...waitingStates]}::text[])) = ${isQueue}::boolean
          and (${source ?? null}::text is null or ${sourceInSql} = ${source ?? null}::text)
          and (${knowledge_item_id ?? null}::uuid is null or l.knowledge_item_id = ${knowledge_item_id ?? null}::uuid
            or l.diff -> 'changes' @> jsonb_build_array(
              jsonb_build_object('knowledge_item_id', ${knowledge_item_id ?? null}::text)))
          and (${after === undefined}::boolean or (${at}, l.id) ${isQueue ? sql`>` : sql`<`}
            (${after?.[0] ?? null}::timestamptz, ${after?.[1] ?? null}::uuid))
        order by ${isQueue ? sql`${at}, l.id` : sql`${at} desc, l.id desc`} limit ${limit + 1}`.execute(
        ctx.trx,
      );
      const { shown, next_cursor } = pageIn(rows, limit, (row) => [row.place_at.toISOString(), row.id]);
      return {
        items: await showProposalRows(ctx, shown),
        next_cursor,
        ...(await readCounts(ctx)),
        next_research: await nextResearch(ctx),
      };
    },
  },

  'review.get': {
    async run(ctx, { proposal_id }) {
      return showProposal(ctx, await findProposal(ctx, proposal_id));
    },
  },

  'review.ask': {
    async run(ctx, { proposal_id, question }) {
      const proposal = await findProposal(ctx, proposal_id);
      if (proposal.target !== 'knowledge') {
        throw refuse.invalid(
          'proposal_id',
          'It is about the instructions of the agents. A Verify run reads the sources of shared knowledge.',
        );
      }
      await ctx.transition({
        table: 'learning_proposals',
        id: proposal.id,
        to: 'proposed',
        from: ['proposed'],
        set: { question },
      });
      const [itemId] = itemIdsOf(proposal, diffOfProposal(proposal));
      await ctx.enqueue({
        kind: 'research.verify',
        payload: {
          learning_proposal_id: proposal.id,
          ...(itemId === undefined ? {} : { knowledge_item_id: itemId }),
        },
        key: `research.verify:${proposal.id}`,
      });
      const [shown] = await showProposalRows(ctx, [await findProposal(ctx, proposal.id)]);
      if (shown === undefined) throw new Error('The proposal was changed and is not there');
      ctx.record({ kind: 'learning_proposal', id: proposal.id, name: String(shown.title) });
      ctx.audit({ reason: question });
      return shown;
    },
  },

  'review.approve': { would: wouldApprove, run: approve },

  'review.reject': { run: reject },

  'review.rollback': { would: wouldRollBack, run: rollBack },
});
