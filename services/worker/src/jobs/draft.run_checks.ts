/** Finishes the eight checks of a draft version. Chapter 21 section 7. */
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'draft.run_checks',
  payload: z.object({ org_id: z.uuid(), draft_version_id: z.uuid() }),
  async run({ inOrg, ports }, { org_id, draft_version_id }) {
    await ports.guardrails.runChecks((work) => inOrg(org_id, work), { draft_version_id });
  },
});
