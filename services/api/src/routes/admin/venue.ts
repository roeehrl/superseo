import contracts from '@superseo/api-contract/ops/admin/venue';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'venue.list': unbuilt,
  'venue.get': unbuilt,
  'venue.due': unbuilt,
  'venue.request_list': unbuilt,
  'venue.propose': unbuilt,
  'venue.verify': unbuilt,
  'venue.change_approve': unbuilt,
  'venue.change_reject': unbuilt,
});
