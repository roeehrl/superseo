import contracts from '@superseo/api-contract/ops/admin/abuse';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'abuse.list': unbuilt,
  'abuse.get': unbuilt,
  'abuse.notice_list': unbuilt,
  'abuse.flag_resolve': unbuilt,
  'abuse.sending_suspend': unbuilt,
  'abuse.sending_resume': unbuilt,
  'abuse.mailbox_suspend': unbuilt,
  'abuse.mailbox_resume': unbuilt,
  'abuse.suspend': unbuilt,
  'abuse.unsuspend': unbuilt,
  'abuse.limit_set': unbuilt,
});
