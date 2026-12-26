import contracts from '@superseo/api-contract/ops/main/member';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'member.list': unbuilt,
  'member.invite': unbuilt,
  'member.invite_cancel': unbuilt,
  'member.invite_resend': unbuilt,
  'member.invite_accept': unbuilt,
  'member.role_set': unbuilt,
  'member.remove': unbuilt,
  'member.profile_update': unbuilt,
  'member.session_list': unbuilt,
  'member.session_end': unbuilt,
});
