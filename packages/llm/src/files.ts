/** Images for a model, by the id of a row of `files`. */
import type { FileStore } from '@superseo/api-contract/ports';
import type { Database } from '@superseo/db';
import { callerFor } from './ledger.ts';
import { type ImageReader, ProviderError } from './provider.ts';

/** The smallest limit of the providers for one image. */
const mostBytes = 5 * 1024 * 1024;
const platformAdmin = { kind: 'job', app: 'admin' } as const;

export function createImageReader(deps: {
  database: Database;
  /** The admin app's handle for platform evaluation images (`org_id is null`). */
  platform?: Database | null;
  files: Pick<FileStore, 'get'>;
}): ImageReader {
  return {
    async read(file, organization) {
      const refuse = (why: string) => new ProviderError('bad_request', `The image ${file} ${why}`);
      // `files` hides `org_id is null` rows from `superseo_api` on SELECT (`org_id = app.org_id()`), so platform
      // evaluation images are read through `platform` (`superseo_admin`, `org_id is not distinct from app.org_id()`).
      const usePlatform = organization === null && deps.platform != null;
      const reader = usePlatform && deps.platform != null ? deps.platform : deps.database;
      const caller = usePlatform ? platformAdmin : callerFor(organization);
      const row = await reader.transaction(
        caller,
        (trx) => {
          const base = trx
            .selectFrom('files')
            .select(['r2_key', 'content_type'])
            .where('id', '=', file)
            .where('state', '=', 'ready');
          return (organization === null ? base.where('org_id', 'is', null) : base).executeTakeFirst();
        },
        { readOnly: true },
      );
      if (row === undefined) throw refuse('is not there');
      if (!row.content_type.startsWith('image/')) throw refuse(`is of the type ${row.content_type}`);
      const found = await deps.files.get(row.r2_key);
      if (found === null) throw refuse('is not in the store');
      if (found.size_bytes > mostBytes) throw refuse('is larger than a model takes');
      const chunks: Uint8Array[] = [];
      for await (const chunk of found.body) chunks.push(chunk);
      return { contentType: row.content_type, bytes: Buffer.concat(chunks) };
    },
  };
}
