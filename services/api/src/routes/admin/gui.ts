import contracts from '@superseo/api-contract/ops/admin/gui';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'gui.manifest': unbuilt,
  'gui.view_list': unbuilt,
  'gui.view_state_get': unbuilt,
  'gui.intent_send': unbuilt,
  'gui.link_set': unbuilt,
  'gui.link_remove': unbuilt,
  'gui.prefs_get': unbuilt,
  'gui.prefs_set': unbuilt,
  'gui.view_register': unbuilt,
  'gui.view_state_put': unbuilt,
  'gui.view_result_post': unbuilt,
  'gui.showing_stop': unbuilt,
  'gui.showing_resume': unbuilt,
});
