import contracts from '@superseo/api-contract/ops/main/outreach';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'outreach.mailbox_list': unbuilt,
  'outreach.mailbox_get': unbuilt,
  'outreach.mailbox_check': unbuilt,
  'outreach.mailbox_update': unbuilt,
  'outreach.mailbox_pause': unbuilt,
  'outreach.mailbox_resume': unbuilt,
  'outreach.sequence_list': unbuilt,
  'outreach.sequence_get': unbuilt,
  'outreach.sequence_create': unbuilt,
  'outreach.sequence_update': unbuilt,
  'outreach.sequence_enroll': unbuilt,
  'outreach.sequence_remove': unbuilt,
  'outreach.sequence_preview': unbuilt,
  'outreach.sequence_start': unbuilt,
  'outreach.sequence_pause': unbuilt,
  'outreach.sequence_resume': unbuilt,
  'outreach.sequence_stop': unbuilt,
  'outreach.sequence_delete': unbuilt,
  'outreach.note_send': unbuilt,
});
