/** `run` of the main registry: Runs and their steps */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('run', {
  'run.list': unbuiltContract,
  'run.get': unbuiltContract,
  'run.step_get': unbuiltContract,
  'run.activity': unbuiltContract,
  'run.start': unbuiltContract,
  'run.stop': unbuiltContract,
  'run.retry': unbuiltContract,
  'run.replay': unbuiltContract,
  'run.fork': unbuiltContract,
  'run.trace_export': unbuiltContract,
  'run.trace_destination_get': unbuiltContract,
  'run.trace_destination_set': unbuiltContract,
});
