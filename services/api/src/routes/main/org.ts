import contracts from '@superseo/api-contract/ops/main/org';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'org.list': unbuilt,
  'org.get': unbuilt,
  'org.create': unbuilt,
  'org.update': unbuilt,
  'org.search': unbuilt,
  'org.agents_pause': unbuilt,
  'org.agents_resume': unbuilt,
  'org.outbound_pause': unbuilt,
  'org.outbound_resume': unbuilt,
  'org.audit_list': unbuilt,
  'org.access_list': unbuilt,
  'org.query_run': unbuilt,
  'org.query_list': unbuilt,
  'org.query_save': unbuilt,
  'org.query_remove': unbuilt,
  'org.export_start': unbuilt,
  'org.export_list': unbuilt,
  'org.export_schedule_list': unbuilt,
  'org.export_schedule_set': unbuilt,
  'org.data_delete': unbuilt,
  'org.delete': unbuilt,
});
