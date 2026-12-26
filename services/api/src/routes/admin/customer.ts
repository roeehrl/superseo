import contracts from '@superseo/api-contract/ops/admin/customer';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'customer.list': unbuilt,
  'customer.get': unbuilt,
  'customer.note_add': unbuilt,
  'customer.invite': unbuilt,
  'customer.delete': unbuilt,
});
