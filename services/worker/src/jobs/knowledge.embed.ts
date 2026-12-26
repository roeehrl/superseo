/** Gives the shared knowledge its vectors: one item that changed, or every one without a current vector. */
import { embedKnowledge } from '@superseo/agents/knowledge';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'knowledge.embed',
  payload: z.object({ knowledge_item_id: z.uuid().optional() }),
  async run({ admin: platform, ports, log }, { knowledge_item_id: id }) {
    const done = await embedKnowledge({ platform, model: ports.model }, id === undefined ? undefined : [id]);
    log.info({ done }, 'Embedded the knowledge');
  },
});
