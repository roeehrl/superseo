/**
 * A local filesystem stand-in for Cloudflare R2, used only when `DEPLOYMENT=development` and
 * `R2_ACCOUNT=development` (scripts/dev-run.sh and scripts/ci/evaluate/side.ts) so programs
 * can store and read evaluation journals and fixture pictures without hitting a non-existent R2 host.
 */
import { createHmac } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Clock } from '@superseo/api-contract/primitives';
import { callerParameter } from './r2.ts';
import { contentDisposition, type ManagedFileStore, organizationPrefix } from './store.ts';

interface LocalFileMeta {
  readonly key: string;
  readonly content_type: string;
  readonly size_bytes: number;
  readonly put_at: string;
}

export interface LocalFileStoreOptions {
  readonly root: string;
  readonly account: string;
  readonly bucket: string;
  readonly clock: Pick<Clock, 'now'>;
}

const isMissing = (error: unknown): boolean => (error as { code?: string } | null)?.code === 'ENOENT';

const encodeKey = (key: string): string => Buffer.from(key, 'utf8').toString('base64url');

export function createLocalFileStore(options: LocalFileStoreOptions): ManagedFileStore {
  const { root, account, bucket, clock } = options;
  const origin = `https://${account}.r2.cloudflarestorage.com`;
  const signingKey = 'local-development-file-store-signing-key';

  const paths = (key: string) => {
    const stem = encodeKey(key);
    return { bin: join(root, `${stem}.bin`), meta: join(root, `${stem}.json`) };
  };

  const ensureRoot = () => mkdir(root, { recursive: true });

  const readMeta = async (metaPath: string): Promise<LocalFileMeta | null> => {
    try {
      return JSON.parse(await readFile(metaPath, 'utf8')) as LocalFileMeta;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  };

  const sign = (method: string, url: URL): string => {
    const signed = [...url.searchParams].filter(([name]) => name !== 'X-Amz-Signature').sort();
    return createHmac('sha256', signingKey)
      .update(`${method} ${url.pathname} ${JSON.stringify(signed)}`)
      .digest('hex');
  };

  const signedUrl = (
    method: 'GET' | 'PUT',
    key: string,
    lasts_seconds: number,
    more: Record<string, string>,
  ): string => {
    const url = new URL(`${origin}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
    for (const [name, value] of Object.entries(more)) url.searchParams.set(name, value);
    url.searchParams.set(
      'X-Amz-Date',
      clock
        .now()
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}/, ''),
    );
    url.searchParams.set('X-Amz-Expires', String(lasts_seconds));
    url.searchParams.set('X-Amz-Signature', sign(method, url));
    return url.href;
  };

  const removeMatching = async (predicate: (meta: LocalFileMeta) => boolean): Promise<number> => {
    let entries: string[];
    try {
      entries = await readdir(root);
    } catch (error) {
      if (isMissing(error)) return 0;
      throw error;
    }
    let removed = 0;
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const metaPath = join(root, entry);
      const meta = await readMeta(metaPath);
      if (meta === null || !predicate(meta)) continue;
      await Promise.all([
        rm(metaPath, { force: true }),
        rm(join(root, `${entry.slice(0, -'.json'.length)}.bin`), { force: true }),
      ]);
      removed += 1;
    }
    return removed;
  };

  return {
    async head(key) {
      const meta = await readMeta(paths(key).meta);
      if (meta === null) return null;
      return { key: meta.key, content_type: meta.content_type, size_bytes: meta.size_bytes };
    },

    async put({ key, body, content_type }) {
      await ensureRoot();
      let bytes: Buffer;
      if (body instanceof Uint8Array) {
        bytes = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
      } else {
        const chunks: Uint8Array[] = [];
        for await (const chunk of body) chunks.push(chunk);
        bytes = Buffer.concat(chunks);
      }
      const { bin, meta } = paths(key);
      const record: LocalFileMeta = {
        key,
        content_type,
        size_bytes: bytes.byteLength,
        put_at: clock.now().toISOString(),
      };
      await writeFile(bin, bytes);
      await writeFile(meta, JSON.stringify(record));
      return { key, content_type, size_bytes: bytes.byteLength };
    },

    async get(key) {
      const { bin, meta: metaPath } = paths(key);
      const meta = await readMeta(metaPath);
      if (meta === null) return null;
      let bytes: Buffer;
      try {
        bytes = await readFile(bin);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      return {
        key: meta.key,
        content_type: meta.content_type,
        size_bytes: meta.size_bytes,
        body: Readable.from([bytes]) as AsyncIterable<Uint8Array>,
      };
    },

    async remove(key) {
      const { bin, meta } = paths(key);
      await Promise.all([rm(bin, { force: true }), rm(meta, { force: true })]);
    },

    async removeArea(orgId, area, before) {
      const prefix = `${organizationPrefix(orgId)}${area}/`;
      return removeMatching((meta) => meta.key.startsWith(prefix) && new Date(meta.put_at) < before);
    },

    async removeOrganization(orgId) {
      const prefix = organizationPrefix(orgId);
      return removeMatching((meta) => meta.key.startsWith(prefix));
    },

    async downloadLink(key, { name, lasts_seconds, caller }) {
      return signedUrl('GET', key, lasts_seconds, {
        'response-content-disposition': contentDisposition(name),
        ...(caller === undefined ? {} : { [callerParameter]: caller }),
      });
    },

    async uploadLink(key, { content_type, size_bytes, lasts_seconds }) {
      return signedUrl('PUT', key, lasts_seconds, {
        'content-type': content_type,
        'content-length': String(size_bytes),
      });
    },
  };
}
