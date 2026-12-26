import contracts from '@superseo/api-contract/ops/admin/research';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'research.run_start': unbuilt,
});
