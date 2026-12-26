/**
 * One try to send one event to one webhook. Chapter 01 section 8. A try that the address refused is written
 * down and queues the next itself, 12 in all over 24 hours. The tries of this job are for a try that could
 * not even be written.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'webhook.deliver',
  payload: z.object({
    org_id: z.uuid(),
    webhook_id: z.uuid(),
    /** Left out for the test of `event.webhook_test`. */
    event_number: z.int().nullish(),
  }),
  async run({ deliveries, log }, payload) {
    const { state, response_code } = await deliveries.deliver(payload);
    log.info({ webhook_id: payload.webhook_id, state, response_code }, 'A webhook');
  },
});
