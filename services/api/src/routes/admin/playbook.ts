import contracts from '@superseo/api-contract/ops/admin/playbook';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'playbook.list': unbuilt,
  'playbook.get': unbuilt,
  'playbook.draft_save': unbuilt,
  'playbook.shadow_start': unbuilt,
  'playbook.shadow_stop': unbuilt,
  'playbook.promote': unbuilt,
  'playbook.rollback': unbuilt,
});
