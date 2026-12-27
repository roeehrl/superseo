import { defineJob } from '../define.ts';
import { readStoreSearch, searchPayload } from '../store_listings_jobs/index.ts';

/** The browser reads two of the stores and the vendor the third, so the switch of the browser holds the first alone. */
export default defineJob({
  kind: 'sample.store_search',
  payload: searchPayload,
  holds: {},
  run: readStoreSearch,
});
