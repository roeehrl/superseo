/** `playbook` of the admin registry: The six product-type playbooks */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('playbook', {
  'playbook.list': unbuiltContract,
  'playbook.get': unbuiltContract,
  'playbook.draft_save': unbuiltContract,
  'playbook.shadow_start': unbuiltContract,
  'playbook.shadow_stop': unbuiltContract,
  'playbook.promote': unbuiltContract,
  'playbook.rollback': unbuiltContract,
});
