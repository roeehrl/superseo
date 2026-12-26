/** `org` of the main registry: The organization itself, its pause switches, its logs, exports and deletion */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('org', {
  'org.list': unbuiltContract,
  'org.get': unbuiltContract,
  'org.create': unbuiltContract,
  'org.update': unbuiltContract,
  'org.search': unbuiltContract,
  'org.agents_pause': unbuiltContract,
  'org.agents_resume': unbuiltContract,
  'org.outbound_pause': unbuiltContract,
  'org.outbound_resume': unbuiltContract,
  'org.audit_list': unbuiltContract,
  'org.access_list': unbuiltContract,
  'org.query_run': unbuiltContract,
  'org.query_list': unbuiltContract,
  'org.query_save': unbuiltContract,
  'org.query_remove': unbuiltContract,
  'org.export_start': unbuiltContract,
  'org.export_list': unbuiltContract,
  'org.export_schedule_list': unbuiltContract,
  'org.export_schedule_set': unbuiltContract,
  'org.data_delete': unbuiltContract,
  'org.delete': unbuiltContract,
});
