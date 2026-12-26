/**
 * Hands on the events that a transaction just wrote. The worker's own loop does the same every few seconds,
 * for events whose job was lost (src/compose.ts).
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'event.dispatch',
  payload: z.object({ org_id: z.uuid().nullish() }),
  async run({ dispatcher }) {
    await dispatcher.drain();
  },
});
