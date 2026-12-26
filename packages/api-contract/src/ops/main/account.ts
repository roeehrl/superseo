/** `account` of the main registry: Connected accounts and their standing */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('account', {
  'account.list': unbuiltContract,
  'account.get': unbuiltContract,
  'account.add': unbuiltContract,
  'account.update': unbuiltContract,
  'account.standing_check': unbuiltContract,
  'account.standing_report': unbuiltContract,
  'account.pause': unbuiltContract,
  'account.resume': unbuiltContract,
  'account.remove': unbuiltContract,
  'account.code_source_set': unbuiltContract,
});
