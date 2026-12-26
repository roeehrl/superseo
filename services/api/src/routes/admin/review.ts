import contracts from '@superseo/api-contract/ops/admin/review';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'review.list': unbuilt,
  'review.get': unbuilt,
  'review.ask': unbuilt,
  'review.approve': unbuilt,
  'review.reject': unbuilt,
  'review.rollback': unbuilt,
});
