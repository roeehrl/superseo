/** `model` of the admin registry: Models, tasks and routes */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('model', {
  'model.list': unbuiltContract,
  'model.save': unbuiltContract,
  'model.task_list': unbuiltContract,
  'model.task_update': unbuiltContract,
  'model.route_get': unbuiltContract,
  'model.route_history': unbuiltContract,
  'model.route_draft_save': unbuiltContract,
  'model.route_set': unbuiltContract,
  'model.route_rollback': unbuiltContract,
  'model.shadow_start': unbuiltContract,
  'model.shadow_stop': unbuiltContract,
  'model.shadow_get': unbuiltContract,
});
