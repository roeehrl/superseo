import contracts from '@superseo/api-contract/ops/main/instruction';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'instruction.list': unbuilt,
  'instruction.get': unbuilt,
  'instruction.version_list': unbuilt,
  'instruction.save': unbuilt,
  'instruction.test': unbuilt,
  'instruction.activate': unbuilt,
  'instruction.rollback': unbuilt,
  'instruction.case_list': unbuilt,
  'instruction.case_save': unbuilt,
  'instruction.case_remove': unbuilt,
});
