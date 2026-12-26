/** `browser` of the main registry: Browser sessions, hand-offs, recordings, the vault */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('browser', {
  'browser.session_list': unbuiltContract,
  'browser.session_get': unbuiltContract,
  'browser.session_open': unbuiltContract,
  'browser.session_close': unbuiltContract,
  'browser.search': unbuiltContract,
  'browser.fetch': unbuiltContract,
  'browser.read': unbuiltContract,
  'browser.act': unbuiltContract,
  'browser.handoff_open': unbuiltContract,
  'browser.handoff_list': unbuiltContract,
  'browser.handoff_assign': unbuiltContract,
  'browser.handoff_take': unbuiltContract,
  'browser.handoff_return': unbuiltContract,
  'browser.frame_get': unbuiltContract,
  'browser.recording_list': unbuiltContract,
  'browser.recording_get': unbuiltContract,
  'browser.recording_delete': unbuiltContract,
  'browser.vault_list': unbuiltContract,
  'browser.vault_set': unbuiltContract,
  'browser.vault_remove': unbuiltContract,
  'browser.profile_list': unbuiltContract,
  'browser.profile_reset': unbuiltContract,
});
