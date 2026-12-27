import { defineJob } from '../define.ts';
import { listingPayload, readRatings } from '../store_listings_jobs/index.ts';

export default defineJob({
  kind: 'collect.store_ratings',
  payload: listingPayload,
  run: readRatings,
});
