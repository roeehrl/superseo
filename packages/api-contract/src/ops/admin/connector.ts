/** `connector` of the admin registry: The platform's own app credentials at each provider */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('connector', {
  'connector.list': unbuiltContract,
  'connector.get': unbuiltContract,
  'connector.key_set': unbuiltContract,
  'connector.check': unbuiltContract,
  'connector.quota_set': unbuiltContract,
  'connector.disable': unbuiltContract,
  'connector.enable': unbuiltContract,
});
