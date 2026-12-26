import contracts from '@superseo/api-contract/ops/admin/worker';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'worker.list': unbuilt,
});
