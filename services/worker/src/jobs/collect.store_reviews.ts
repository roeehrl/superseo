import { defineJob } from '../define.ts';
import { listingPayload, readReviews, reviewsUnread } from '../store_listings_jobs/index.ts';

/**
 * Collecting goes on while the agents are off (chapter 25 section 12), so the switches hold the sorting alone, which
 * looks at them itself.
 */
export default defineJob({
  kind: 'collect.store_reviews',
  payload: listingPayload,
  holds: {},
  run: readReviews,
  gaveUp: reviewsUnread,
});
