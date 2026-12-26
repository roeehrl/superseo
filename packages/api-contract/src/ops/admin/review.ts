/** `review` of the admin registry: The knowledge review queue */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('review', {
  'review.list': unbuiltContract,
  'review.get': unbuiltContract,
  'review.ask': unbuiltContract,
  'review.approve': unbuiltContract,
  'review.reject': unbuiltContract,
  'review.rollback': unbuiltContract,
});
