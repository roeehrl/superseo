/** `store` of the main registry: New group (chapter 11). Store listings, tracked terms, reviews and listing experiments */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('store', {
  'store.listing_get': unbuiltContract,
  'store.listing_history': unbuiltContract,
  'store.listing_refresh': unbuiltContract,
  'store.keyword_list': unbuiltContract,
  'store.keyword_save': unbuiltContract,
  'store.review_list': unbuiltContract,
  'store.experiment_list': unbuiltContract,
  'store.experiment_get': unbuiltContract,
  'store.experiment_save': unbuiltContract,
  'store.experiment_start': unbuiltContract,
  'store.experiment_stop': unbuiltContract,
  'store.experiment_record': unbuiltContract,
});
