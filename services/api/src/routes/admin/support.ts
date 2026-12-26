import contracts from '@superseo/api-contract/ops/admin/support';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'support.view_as_list': unbuilt,
  'support.view_as_start': unbuilt,
  'support.view_as_write_enable': unbuilt,
  'support.view_as_end': unbuilt,
});
