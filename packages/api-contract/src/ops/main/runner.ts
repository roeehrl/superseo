/** `runner` of the main registry: Runners on the customer's machines */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('runner', {
  'runner.list': unbuiltContract,
  'runner.get': unbuiltContract,
  'runner.enroll_start': unbuiltContract,
  'runner.update': unbuiltContract,
  'runner.revoke': unbuiltContract,
});
