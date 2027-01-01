/** One confirmed update. A retry must still refer to the same task, source, installation and approval. */
import { ownRepository } from '@superseo/api/domain/sources/repository';
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { OrgCall, OwnWrite } from '../sending/index.ts';

const change = z.object({
  source_id: z.uuid(),
  connection_id: z.uuid(),
  request: z.uuid(),
  state: z.string(),
  fields: z.object({
    repository: z.string(),
    description: z.string(),
    homepage: z.string(),
    topics: z.array(z.string()),
  }),
});

export function metadataWrite(org_id: string, id: string, request: string): OwnWrite<{ repository: string }> {
  async function result(call: OrgCall, error: string | null) {
    await call.trx
      .updateTable('tasks')
      .set({
        repository_update: sql`repository_update || ${json({ state: error === null ? 'done' : 'refused', error })}::jsonb`,
        preparation: null,
        prepared_at: null,
      })
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .where('kind', '=', 'oss.repo_settings')
      .where(sql<boolean>`repository_update->>'request'=${request} and repository_update->>'state'='queued'`)
      .execute();
  }
  return {
    org_id,
    async read(call) {
      const task = await call.trx
        .selectFrom('tasks')
        .select(['state', 'product_id', 'repository_update'])
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .where('kind', '=', 'oss.repo_settings')
        .forUpdate()
        .executeTakeFirst();
      const parsed = change.safeParse(task?.repository_update);
      if (!task || !parsed.success || parsed.data.request !== request || parsed.data.state !== 'queued')
        return null;
      if (!['held', 'scheduled', 'preparing', 'needs_person'].includes(task.state))
        throw refuse.state(task.state, 'Task no longer open.');
      const { fields, source_id, connection_id } = parsed.data;
      const target = await ownRepository(call, task.product_id, fields.repository, 'metadata.write');
      if (target.source.id !== source_id || target.connection_id !== connection_id)
        throw refuse.state('changed', 'The approved repository connection changed.');
      return {
        write: {
          connection_id,
          method: 'set_repository_metadata',
          args: fields,
          key: `metadata:${id}:${request}`,
        },
        from: { product_id: task.product_id },
      };
    },
    record: (call) => result(call, null),
    refuse: result,
    unknown: result,
  };
}
