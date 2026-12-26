import contracts from '@superseo/api-contract/ops/main/lead';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'lead.list': unbuilt,
  'lead.get': unbuilt,
  'lead.find': unbuilt,
  'lead.add': unbuilt,
  'lead.import': unbuilt,
  'lead.update': unbuilt,
  'lead.refresh': unbuilt,
  'lead.person_add': unbuilt,
  'lead.person_update': unbuilt,
  'lead.person_remove': unbuilt,
  'lead.fact_remove': unbuilt,
  'lead.note_add': unbuilt,
  'lead.qualify': unbuilt,
  'lead.close': unbuilt,
  'lead.reopen': unbuilt,
  'lead.snooze': unbuilt,
  'lead.stage_set': unbuilt,
  'lead.outcome_record': unbuilt,
  'lead.merge': unbuilt,
  'lead.delete': unbuilt,
});
