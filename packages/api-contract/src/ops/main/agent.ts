/** `agent` of the main registry: Agents, their types, notes and directives */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('agent', {
  'agent.list': unbuiltContract,
  'agent.get': unbuiltContract,
  'agent.map': unbuiltContract,
  'agent.type_list': unbuiltContract,
  'agent.type_save': unbuiltContract,
  'agent.type_remove': unbuiltContract,
  'agent.pause': unbuiltContract,
  'agent.resume': unbuiltContract,
  'agent.directive_set': unbuiltContract,
  'agent.note_list': unbuiltContract,
  'agent.note_save': unbuiltContract,
  'agent.note_remove': unbuiltContract,
  'agent.escalate': unbuiltContract,
});
