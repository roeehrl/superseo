/** Images for a model, by the id of a row of `files`. */
import type { FileStore } from '@superseo/api-contract/ports';
import type { Database } from '@superseo/db';
import { callerFor } from './ledger.ts';
import { type ImageReader, ProviderError } from './provider.ts';

/** The smallest limit of the providers for one image. */
const mostBytes = 5 * 1024 * 1024;

export function createImageReader(deps: { database: Database; files: Pick<FileStore, 'get'> }): ImageReader {
  return {
    async read(file, organization) {
      const refuse = (why: string) => new ProviderError('bad_request', `The image ${file} ${why}`);
      // Read as the organization, so the row of another one does not exist here.
      const row = await deps.database.transaction(
        callerFor(organization),
        (trx) =>
          trx
            .selectFrom('files')
            .select(['r2_key', 'content_type'])
            .where('id', '=', file)
            .where('state', '=', 'ready')
            .executeTakeFirst(),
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
