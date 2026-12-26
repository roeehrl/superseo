import contracts from '@superseo/api-contract/ops/main/store';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'store.listing_get': unbuilt,
  'store.listing_history': unbuilt,
  'store.listing_refresh': unbuilt,
  'store.keyword_list': unbuilt,
  'store.keyword_save': unbuilt,
  'store.review_list': unbuilt,
  'store.experiment_list': unbuilt,
  'store.experiment_get': unbuilt,
  'store.experiment_save': unbuilt,
  'store.experiment_start': unbuilt,
  'store.experiment_stop': unbuilt,
  'store.experiment_record': unbuilt,
});
