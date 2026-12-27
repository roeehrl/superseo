/**
 * What a change of the rulebook means in each organization. Chapter 16 section 12, chapter 21 section 8.1. Without an
 * organization it queues one job for each, so that one that fails holds no other back.
 */
import { carryChange } from '@superseo/api/venues';
import { z } from 'zod';
import { fanOut } from '../agent_runs/index.ts';
import { deskFor } from '../api.ts';
import { defineJob } from '../define.ts';

const kind = 'venue.apply_change';

export default defineJob({
  kind,
  payload: z.object({
    venue_verification_id: z.uuid(),
    stage: z.enum(['applied', 'decided']),
    org_id: z.uuid().optional(),
  }),
  async run(ctx, { org_id, ...change }) {
    if (org_id === undefined) {
      const id = `${change.venue_verification_id}:${change.stage}`;
      await fanOut(ctx, kind, async () => [{ id, payload: change }]);
      return undefined;
    }
    const carried = await ctx.inOrg(org_id, (call) =>
      carryChange(deskFor(call, ctx.ports.machines, ctx.hard), ctx.ports.guardrails, change),
    );
    ctx.log.info({ org_id, ...change, ...carried }, 'The change of the rulebook reached the organization');
    return undefined;
  },
});
