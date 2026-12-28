/**
 * Tells the outside checker that the worker is alive. Chapter 25 section 9. It is queued by the sweep, so a
 * worker whose sweep stands still falls silent too.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'worker.heartbeat',
  payload: z.object({}),
  retry: { waits: [30_000, 60_000] },
  async run({ heartbeat }) {
    await heartbeat.beat();
  },
});
