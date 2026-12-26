/** `insight` of the main registry: What the numbers show */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('insight', {
  'insight.list': unbuiltContract,
  'insight.get': unbuiltContract,
  'insight.save': unbuiltContract,
  'insight.dispute': unbuiltContract,
  'insight.dismiss': unbuiltContract,
});
