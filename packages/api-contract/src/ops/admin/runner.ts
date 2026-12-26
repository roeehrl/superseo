/** `runner` of the admin registry: Customers' runners: version and health only */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('runner', {
  'runner.list': unbuiltContract,
  'runner.get': unbuiltContract,
  'runner.policy_get': unbuiltContract,
  'runner.policy_set': unbuiltContract,
  'runner.channel_set': unbuiltContract,
  'runner.refuse': unbuiltContract,
});
