/** `lead` of the main registry: The CRM */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('lead', {
  'lead.list': unbuiltContract,
  'lead.get': unbuiltContract,
  'lead.find': unbuiltContract,
  'lead.add': unbuiltContract,
  'lead.import': unbuiltContract,
  'lead.update': unbuiltContract,
  'lead.refresh': unbuiltContract,
  'lead.person_add': unbuiltContract,
  'lead.person_update': unbuiltContract,
  'lead.person_remove': unbuiltContract,
  'lead.fact_remove': unbuiltContract,
  'lead.note_add': unbuiltContract,
  'lead.qualify': unbuiltContract,
  'lead.close': unbuiltContract,
  'lead.reopen': unbuiltContract,
  'lead.snooze': unbuiltContract,
  'lead.stage_set': unbuiltContract,
  'lead.outcome_record': unbuiltContract,
  'lead.merge': unbuiltContract,
  'lead.delete': unbuiltContract,
});
