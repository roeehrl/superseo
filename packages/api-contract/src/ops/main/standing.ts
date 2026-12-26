/** `standing` of the main registry: New group (chapter 28). Standing approvals: a scope a person approves once, and what left under it */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('standing', {
  'standing.list': unbuiltContract,
  'standing.get': unbuiltContract,
  'standing.preview': unbuiltContract,
  'standing.propose': unbuiltContract,
  'standing.give': unbuiltContract,
  'standing.decline': unbuiltContract,
  'standing.renew': unbuiltContract,
  'standing.tighten': unbuiltContract,
  'standing.pause': unbuiltContract,
  'standing.resume': unbuiltContract,
  'standing.end': unbuiltContract,
  'standing.release_list': unbuiltContract,
});
