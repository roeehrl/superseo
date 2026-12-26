/** `member` of the main registry: The people of the organization and their roles */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('member', {
  'member.list': unbuiltContract,
  'member.invite': unbuiltContract,
  'member.invite_cancel': unbuiltContract,
  'member.invite_resend': unbuiltContract,
  'member.invite_accept': unbuiltContract,
  'member.role_set': unbuiltContract,
  'member.remove': unbuiltContract,
  'member.profile_update': unbuiltContract,
  'member.session_list': unbuiltContract,
  'member.session_end': unbuiltContract,
});
