/**
 * What a change of the rulebook means in each organization, an entry that is not verified any more, and one that is
 * verified again. Chapter 16 section 12, chapter 21 section 8.1, chapter 13 section 5.12 for the launches. Without an organization it queues one job for each, so that one that fails holds
 * no other back.
 */
import { actOf } from '@superseo/api/domain/release/desk';
import { releaseReadLaunches } from '@superseo/api/domain/tasks_drafts/let-go';
import { carryChange } from '@superseo/api/venues';
import { z } from 'zod';
import { eachOrganization, fanOut } from '../agent_runs/index.ts';
import { deskFor } from '../api.ts';
import { defineJob } from '../define.ts';
import { askAboutUnverified } from '../research_jobs/override-review.ts';

const kind = 'venue.apply_change';

export default defineJob({
  kind,
  payload: z.discriminatedUnion('stage', [
    z.object({
      venue_verification_id: z.uuid(),
      stage: z.enum(['applied', 'decided']),
      org_id: z.uuid().optional(),
    }),
    z.object({
      venue_id: z.uuid(),
      stage: z.literal('unverified'),
      /** When it became so. An override that an admin looked at later is left alone. */
      since: z.iso.datetime(),
      org_id: z.uuid().optional(),
    }),
    /** Few organizations have a launch there, so one job lets them go on. */
    z.object({ venue_id: z.uuid(), stage: z.literal('verified'), org_id: z.undefined().optional() }),
  ]),
  async run(ctx, { org_id, ...change }) {
    if (change.stage === 'unverified') {
      const { venue_id, since } = change;
      if (org_id === undefined) {
        await fanOut(ctx, kind, async () => [{ id: `${venue_id}:unverified`, payload: change }]);
        return undefined;
      }
      const { reviews_asked, drafts_checked_again } = await ctx.inOrg(org_id, async (call) => {
        const asked = await askAboutUnverified(call, { venue_id, since: new Date(since) });
        const { drafts } = await ctx.ports.guardrails.sheetChanged(call, {
          record: { kind: 'venue', id: venue_id },
          product_id: null,
        });
        return { reviews_asked: asked, drafts_checked_again: drafts };
      });
      ctx.log.info(
        { org_id, venue_id, reviews_asked, drafts_checked_again },
        'An entry is not verified any more',
      );
      return undefined;
    }
    if (change.stage === 'verified') {
      const { venue_id } = change;
      await eachOrganization(ctx, async (call) => {
        await releaseReadLaunches(actOf(call), venue_id);
      });
      return undefined;
    }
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
