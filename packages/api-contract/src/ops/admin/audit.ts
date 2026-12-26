/** `audit` of the admin registry: The platform's records */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('audit', {
  'audit.list': unbuiltContract,
  'audit.login_list': unbuiltContract,
  'audit.call_list': unbuiltContract,
  'audit.security_list': unbuiltContract,
  'audit.export': unbuiltContract,
});
