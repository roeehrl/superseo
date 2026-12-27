/**
 * What a decision about shared knowledge means in each organization. Chapter 16 sections 5.4 and 10, chapter 21
 * section 3. Without an organization it queues one job for each, so that one that fails holds no other back.
 */
import { carryKnowledge } from '@superseo/api/knowledge';
import { z } from 'zod';
import { fanOut } from '../agent_runs/index.ts';
import { deskFor } from '../api.ts';
import { defineJob } from '../define.ts';
import { endExpired } from '../research_jobs/expired.ts';

const kind = 'knowledge.apply_change';

export default defineJob({
  kind,
  payload: z.object({
    knowledge_item_id: z.uuid().optional(),
    learning_proposal_id: z.uuid().optional(),
    org_id: z.uuid().optional(),
  }),
  async run(ctx, { org_id, knowledge_item_id, learning_proposal_id }) {
    const about = {
      ...(knowledge_item_id === undefined ? {} : { knowledge_item_id }),
      ...(learning_proposal_id === undefined ? {} : { learning_proposal_id }),
    };
    if (org_id === undefined) {
      const id = Object.values(about).join(':');
      await fanOut(ctx, kind, async () => (id === '' ? [] : [{ id, payload: about }]));
      return undefined;
    }
    const carried = await ctx.inOrg(org_id, (call) =>
      carryKnowledge(deskFor(call, ctx.ports.machines, ctx.hard), about),
    );
    const expired =
      learning_proposal_id !== undefined && (await endExpired(ctx, org_id, learning_proposal_id));
    ctx.log.info({ org_id, ...about, ...carried, expired }, 'The decision reached the organization');
    return undefined;
  },
});
