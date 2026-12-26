/** The platform's own files. The download route and the file tool of the admin server both look here. */
import { type AdminRole, adminRoleReaches } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import { adminOperation } from '@superseo/api-contract/registry';
import { databaseCaller } from '../pipeline/who.ts';
import type { Api } from '../wiring/define.ts';
import type { FoundFile } from './access.ts';

/**
 * A file that belongs to the platform itself, for whoever may make the export of the audit log. Null for one
 * that is not there, or that is a customer's: the admin app never reads those (24 section 12). The role and
 * the time are refusals.
 */
export async function platformFile(
  api: Pick<Api, 'database' | 'clock'>,
  caller: ApiCaller,
  id: string,
): Promise<FoundFile | null> {
  const needed = adminOperation('audit.export').role as AdminRole;
  if (!('role' in caller) || caller.role === null || !adminRoleReaches(caller.role as AdminRole, needed)) {
    throw refuse.role(needed);
  }
  const row = await api.database.transaction(
    databaseCaller(caller, null),
    (trx) =>
      trx
        .selectFrom('files')
        .selectAll()
        .where('org_id', 'is', null)
        .where('id', '=', id)
        .where('state', '<>', 'deleted')
        .executeTakeFirst(),
    { readOnly: true },
  );
  if (row === undefined) return null;
  if (row.expires_at !== null && row.expires_at <= api.clock.now()) {
    throw refuse.expired('This file is past the time it is kept for. Export it again.');
  }
  return {
    source: 'file',
    id: row.id,
    name: row.name,
    kind: row.kind as FoundFile['kind'],
    state: row.state as FoundFile['state'],
    content_type: row.content_type,
    size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
    key: row.r2_key,
    product_id: null,
    made_by: null,
    expires_at: row.expires_at,
    created_at: row.created_at,
  };
}
