/** `outreach` of the main registry: Mailboxes and sequences */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('outreach', {
  'outreach.mailbox_list': unbuiltContract,
  'outreach.mailbox_get': unbuiltContract,
  'outreach.mailbox_check': unbuiltContract,
  'outreach.mailbox_update': unbuiltContract,
  'outreach.mailbox_pause': unbuiltContract,
  'outreach.mailbox_resume': unbuiltContract,
  'outreach.sequence_list': unbuiltContract,
  'outreach.sequence_get': unbuiltContract,
  'outreach.sequence_create': unbuiltContract,
  'outreach.sequence_update': unbuiltContract,
  'outreach.sequence_enroll': unbuiltContract,
  'outreach.sequence_remove': unbuiltContract,
  'outreach.sequence_preview': unbuiltContract,
  'outreach.sequence_start': unbuiltContract,
  'outreach.sequence_pause': unbuiltContract,
  'outreach.sequence_resume': unbuiltContract,
  'outreach.sequence_stop': unbuiltContract,
  'outreach.sequence_delete': unbuiltContract,
  'outreach.note_send': unbuiltContract,
});
