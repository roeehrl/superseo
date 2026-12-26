/**
 * The raw answers of a read, kept in the file store before anything reads them, so that every number can be
 * traced to what the provider said. Chapter 15 section 4.1. `collector_runs.raw_file_key` is the key of the
 * index, which names the parts in their order.
 */
import { type FileStore, orgFileKey } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { type Exchange, exchangeSchema } from './exchange.ts';

const indexSchema = z.strictObject({
  provider: z.string(),
  method: z.string(),
  taken_at: z.iso.datetime(),
  parts: z.array(z.string()),
});

export interface RawFile {
  readonly key: string;
  /** Of all the parts together. */
  readonly bytes: number;
}

export interface Capture {
  keep(exchange: Exchange): Promise<void>;
  /** Writes the index. Null when the provider answered nothing. Called after a failure too. */
  finish(): Promise<RawFile | null>;
}

const type = 'application/json';

export function createCapture(options: {
  readonly files: FileStore;
  readonly clock: Pick<Clock, 'now'>;
  readonly ids: IdSource;
  readonly orgId: string;
  readonly provider: string;
  readonly method: string;
}): Capture {
  const { files, clock, ids, orgId, provider, method } = options;
  const folder = `${provider}/${ids.next()}`;
  const parts: string[] = [];
  let bytes = 0;
  return {
    async keep(exchange) {
      const body = Buffer.from(JSON.stringify(exchange));
      const key = orgFileKey(orgId, 'raw', `${folder}/${String(parts.length + 1).padStart(4, '0')}.json`);
      await files.put({ key, body, content_type: type });
      parts.push(key);
      bytes += body.length;
    },
    async finish() {
      if (parts.length === 0) return null;
      const key = orgFileKey(orgId, 'raw', `${folder}/index.json`);
      const index = { provider, method, taken_at: clock.now().toISOString(), parts };
      await files.put({ key, body: Buffer.from(JSON.stringify(index)), content_type: type });
      return { key, bytes };
    },
  };
}

async function readJson(files: FileStore, key: string): Promise<unknown> {
  const file = await files.get(key);
  if (file === null) return null;
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

/** What the provider said, in its order. Null when it was removed: raw files are kept for a time only. */
export async function readRaw(files: FileStore, key: string): Promise<Exchange[] | null> {
  const index = await readJson(files, key);
  if (index === null) return null;
  const exchanges: Exchange[] = [];
  for (const part of indexSchema.parse(index).parts) {
    const found = await readJson(files, part);
    if (found === null) return null;
    exchanges.push(exchangeSchema.parse(found));
  }
  return exchanges;
}

/** The index goes last, so that a removal that broke off is found and done again. */
export async function removeRaw(files: FileStore, key: string): Promise<void> {
  const index = await readJson(files, key);
  if (index === null) return;
  for (const part of indexSchema.parse(index).parts) await files.remove(part);
  await files.remove(key);
}
