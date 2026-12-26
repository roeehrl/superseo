/** `evaluation` of the admin registry: Suites, cases and comparisons */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('evaluation', {
  'evaluation.list': unbuiltContract,
  'evaluation.get': unbuiltContract,
  'evaluation.case_save': unbuiltContract,
  'evaluation.case_remove': unbuiltContract,
  'evaluation.run': unbuiltContract,
  'evaluation.run_get': unbuiltContract,
  'evaluation.gate_set': unbuiltContract,
});
