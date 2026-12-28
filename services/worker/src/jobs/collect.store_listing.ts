import { defineJob } from '../define.ts';
import { listingPayload, listingUnread, readStoreListing } from '../store_listings_jobs/index.ts';

export default defineJob({
  kind: 'collect.store_listing',
  payload: listingPayload,
  run: readStoreListing,
  gaveUp: listingUnread,
});
