import contracts from '@superseo/api-contract/ops/main/agent';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'agent.list': unbuilt,
  'agent.get': unbuilt,
  'agent.map': unbuilt,
  'agent.type_list': unbuilt,
  'agent.type_save': unbuilt,
  'agent.type_remove': unbuilt,
  'agent.pause': unbuilt,
  'agent.resume': unbuilt,
  'agent.directive_set': unbuilt,
  'agent.note_list': unbuilt,
  'agent.note_save': unbuilt,
  'agent.note_remove': unbuilt,
  'agent.escalate': unbuilt,
});
