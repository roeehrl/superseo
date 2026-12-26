/** The Orchestrator’s turn of the day. A failed one leaves yesterday’s directives in force. */
import { scheduledTurn } from '@superseo/agents';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'run.orchestrator_turn',
  payload: z.object({ org_id: z.uuid() }),
  async run({ agents }, { org_id }) {
    await scheduledTurn(agents, { orgId: org_id, productId: null });
  },
});
