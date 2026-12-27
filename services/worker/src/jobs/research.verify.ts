/**
 * Reads again what the platform relies on: an item (../research_jobs/verify-item.ts), a rulebook entry
 * (../research_jobs/verify-venue.ts), or the pages behind a reviewer's question. Chapter 16 sections 5.4, 10 and 12.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { answerQuestion, sayUnverified, verifyItem } from '../research_jobs/verify-item.ts';
import { venueGaveUp, verifyVenue } from '../research_jobs/verify-venue.ts';

export default defineJob({
  kind: 'research.verify',
  payload: z
    .object({
      knowledge_item_id: z.uuid().optional(),
      venue_id: z.uuid().optional(),
      learning_proposal_id: z.uuid().optional(),
      /** Why an entry is checked before its date, where who queued it says so. */
      trigger: z.enum(['research_finding', 'dated_change']).optional(),
    })
    .refine(({ knowledge_item_id, venue_id, learning_proposal_id }) =>
      [knowledge_item_id, venue_id, learning_proposal_id].some((id) => id !== undefined),
    ),
  async run(ctx, { knowledge_item_id, venue_id, learning_proposal_id, trigger }) {
    // A question names its item too, and it is the question that is answered.
    if (learning_proposal_id !== undefined) return answerQuestion(ctx, learning_proposal_id);
    if (venue_id !== undefined) return verifyVenue(ctx, { venue_id, trigger });
    return knowledge_item_id === undefined ? undefined : verifyItem(ctx, knowledge_item_id);
  },
  async gaveUp(ctx, payload, error) {
    const { venue_id, trigger, ...about } = payload;
    if (venue_id !== undefined) await venueGaveUp(ctx, { venue_id, trigger }, error);
    sayUnverified(ctx, { ...about, ...(venue_id === undefined ? {} : { venue_id }) }, error);
  },
});
