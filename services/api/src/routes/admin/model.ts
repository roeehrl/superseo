import contracts from '@superseo/api-contract/ops/admin/model';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'model.list': unbuilt,
  'model.save': unbuilt,
  'model.task_list': unbuilt,
  'model.task_update': unbuilt,
  'model.route_get': unbuilt,
  'model.route_history': unbuilt,
  'model.route_draft_save': unbuilt,
  'model.route_set': unbuilt,
  'model.route_rollback': unbuilt,
  'model.shadow_start': unbuilt,
  'model.shadow_stop': unbuilt,
  'model.shadow_get': unbuilt,
});
