/** `draft` of the main registry: Drafts, their versions and their checks */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('draft', {
  'draft.list': unbuiltContract,
  'draft.get': unbuiltContract,
  'draft.summary': unbuiltContract,
  'draft.check': unbuiltContract,
  'draft.save': unbuiltContract,
  'draft.recheck': unbuiltContract,
  'draft.check_override': unbuiltContract,
  'draft.discard': unbuiltContract,
});
