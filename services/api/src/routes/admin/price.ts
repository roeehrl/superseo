import contracts from '@superseo/api-contract/ops/admin/price';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'price.list': unbuilt,
  'price.set': unbuilt,
  'price.usage': unbuilt,
});
