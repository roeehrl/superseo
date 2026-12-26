import contracts from '@superseo/api-contract/ops/main/browser';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'browser.session_list': unbuilt,
  'browser.session_get': unbuilt,
  'browser.session_open': unbuilt,
  'browser.session_close': unbuilt,
  'browser.search': unbuilt,
  'browser.fetch': unbuilt,
  'browser.read': unbuilt,
  'browser.act': unbuilt,
  'browser.handoff_open': unbuilt,
  'browser.handoff_list': unbuilt,
  'browser.handoff_assign': unbuilt,
  'browser.handoff_take': unbuilt,
  'browser.handoff_return': unbuilt,
  'browser.frame_get': unbuilt,
  'browser.recording_list': unbuilt,
  'browser.recording_get': unbuilt,
  'browser.recording_delete': unbuilt,
  'browser.vault_list': unbuilt,
  'browser.vault_set': unbuilt,
  'browser.vault_remove': unbuilt,
  'browser.profile_list': unbuilt,
  'browser.profile_reset': unbuilt,
});
