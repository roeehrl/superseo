/** `abuse` of the admin registry: Sending health and suspension */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('abuse', {
  'abuse.list': unbuiltContract,
  'abuse.get': unbuiltContract,
  'abuse.notice_list': unbuiltContract,
  'abuse.flag_resolve': unbuiltContract,
  'abuse.sending_suspend': unbuiltContract,
  'abuse.sending_resume': unbuiltContract,
  'abuse.mailbox_suspend': unbuiltContract,
  'abuse.mailbox_resume': unbuiltContract,
  'abuse.suspend': unbuiltContract,
  'abuse.unsuspend': unbuiltContract,
  'abuse.limit_set': unbuiltContract,
});
