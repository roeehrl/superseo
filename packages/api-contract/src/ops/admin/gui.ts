/** `gui` of the admin registry: The screen list, views and intents of the admin app */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('gui', {
  'gui.manifest': unbuiltContract,
  'gui.view_list': unbuiltContract,
  'gui.view_state_get': unbuiltContract,
  'gui.intent_send': unbuiltContract,
  'gui.link_set': unbuiltContract,
  'gui.link_remove': unbuiltContract,
  'gui.prefs_get': unbuiltContract,
  'gui.prefs_set': unbuiltContract,
  'gui.view_register': unbuiltContract,
  'gui.view_state_put': unbuiltContract,
  'gui.view_result_post': unbuiltContract,
  'gui.showing_stop': unbuiltContract,
  'gui.showing_resume': unbuiltContract,
});
