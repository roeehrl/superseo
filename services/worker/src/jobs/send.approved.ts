/**
 * Sends one approved item by its route. Chapter 19 section 7, chapter 21 section 8, chapter 25 section 6. What an
 * item is and how it leaves is src/approved_sends_jobs, and that it leaves once is src/sending/leave.ts.
 */
import { z } from 'zod';
import { gaveUpSending, sendApproved } from '../approved_sends_jobs/index.ts';
import { defineJob } from '../define.ts';

const minute = 60_000;
const hour = 60 * minute;

export default defineJob({
  kind: 'send.approved',
  payload: z.object({ org_id: z.uuid(), approval_id: z.uuid() }),
  /** It is tried until its `use_by`, which is at most 72 hours after its time. From then on it never leaves. */
  retry: {
    waits: [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 12 }, () => 6 * hour)],
  },
  run: sendApproved,
  gaveUp: gaveUpSending,
});
