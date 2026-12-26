import contracts from '@superseo/api-contract/ops/main/venue';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'venue.list': unbuilt,
  'venue.get': unbuilt,
  'venue.search': unbuilt,
  'venue.listen_set': unbuilt,
  'venue.listen_get': unbuilt,
  'venue.product_set': unbuilt,
  'venue.report': unbuilt,
  'venue.request_add': unbuilt,
  'venue.override_set': unbuilt,
  'venue.autopost_set': unbuilt,
  'venue.opportunity_list': unbuilt,
  'venue.opportunity_get': unbuilt,
  'venue.opportunity_add': unbuilt,
  'venue.opportunity_queue': unbuilt,
  'venue.opportunity_dismiss': unbuilt,
  'venue.listing_list': unbuilt,
  'venue.listing_check': unbuilt,
});
