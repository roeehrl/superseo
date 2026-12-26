/**
 * Takes the default of a decision that nobody answered in time, through the handler that a person's own
 * answer goes through. Chapter 21 section 26. Where it may not be taken now, the record's time stays, and the
 * next sweep queues it again.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { never } from '../retry.ts';

export default defineJob({
  kind: 'decision.default',
  payload: z.object({ org_id: z.uuid(), record_kind: z.string(), record_id: z.uuid() }),
  retry: never,
  async run({ defaults, log }, { org_id, record_kind, record_id }) {
    const outcome = await defaults.take({ org_id, record_kind, record_id });
    log.info({ outcome, record_kind, record_id }, 'A default');
  },
});
