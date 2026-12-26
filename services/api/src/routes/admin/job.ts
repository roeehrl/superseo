import contracts from '@superseo/api-contract/ops/admin/job';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'job.list': unbuilt,
  'job.stats': unbuilt,
  'job.get': unbuilt,
  'job.retry': unbuilt,
  'job.ack': unbuilt,
  'job.cancel': unbuilt,
  'job.schedule_list': unbuilt,
  'job.schedule_set': unbuilt,
});
