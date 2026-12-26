import contracts from '@superseo/api-contract/ops/admin/instruction';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'instruction.list': unbuilt,
  'instruction.get': unbuilt,
  'instruction.draft_save': unbuilt,
  'instruction.promote': unbuilt,
  'instruction.rollback': unbuilt,
});
