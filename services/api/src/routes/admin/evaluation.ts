import contracts from '@superseo/api-contract/ops/admin/evaluation';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'evaluation.list': unbuilt,
  'evaluation.get': unbuilt,
  'evaluation.case_save': unbuilt,
  'evaluation.case_remove': unbuilt,
  'evaluation.run': unbuilt,
  'evaluation.run_get': unbuilt,
  'evaluation.gate_set': unbuilt,
});
