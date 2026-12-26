/** `job` of the admin registry: Jobs, queues and schedules */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('job', {
  'job.list': unbuiltContract,
  'job.stats': unbuiltContract,
  'job.get': unbuiltContract,
  'job.retry': unbuiltContract,
  'job.ack': unbuiltContract,
  'job.cancel': unbuiltContract,
  'job.schedule_list': unbuiltContract,
  'job.schedule_set': unbuiltContract,
});
