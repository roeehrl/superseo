/**
 * Reads again what the platform relies on: an item (../research_jobs/verify-item.ts), a rulebook entry
 * (../research_jobs/verify-venue.ts), or the pages behind a reviewer's question. Chapter 16 sections 5.4, 10 and 12.
 * Without a record it is the daily round, which queues what stayed open (../research_jobs/round.ts).
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { checkReasons } from '../research_jobs/places.ts';
import { goRound } from '../research_jobs/round.ts';
import { answerQuestion, sayUnverified, verifyItem } from '../research_jobs/verify-item.ts';
import { venueGaveUp, verifyVenue } from '../research_jobs/verify-venue.ts';

export default defineJob({
  kind: 'research.verify',
  payload: z
    .object({
      knowledge_item_id: z.uuid().optional(),
      venue_id: z.uuid().optional(),
      learning_proposal_id: z.uuid().optional(),
      /** Why an entry is checked. Left out by the sweep, whose reason is the date of the entry. */
      trigger: z.enum(checkReasons).optional(),
    })
    .refine(({ venue_id, trigger }) => trigger === undefined || venue_id !== undefined, {
      error: 'A reason belongs to the check of an entry',
    }),
  async run(ctx, { knowledge_item_id, venue_id, learning_proposal_id, trigger }) {
    // A question names its item too, and it is the question that is answered.
    if (learning_proposal_id !== undefined) return answerQuestion(ctx, learning_proposal_id);
    if (venue_id !== undefined) return verifyVenue(ctx, { venue_id, trigger });
    return knowledge_item_id === undefined ? goRound(ctx) : verifyItem(ctx, knowledge_item_id);
  },
  async gaveUp(ctx, payload, error) {
    const { venue_id, trigger, ...about } = payload;
    if (Object.values({ venue_id, ...about }).every((id) => id === undefined)) return;
    if (venue_id !== undefined) await venueGaveUp(ctx, { venue_id, trigger }, error);
    sayUnverified(ctx, { ...about, ...(venue_id === undefined ? {} : { venue_id }) }, error);
  },
});
