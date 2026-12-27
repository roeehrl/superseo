import { defineJob } from '../define.ts';
import { experimentPayload, followExperiment } from '../store_listings_jobs/index.ts';

export default defineJob({
  kind: 'store.experiment_follow',
  payload: experimentPayload,
  run: followExperiment,
});
