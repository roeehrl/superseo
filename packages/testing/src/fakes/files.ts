/**
 * R2, as a store in memory with the interface of `createR2Store`. Chapter 26 section 2.
 *
 *   const store = createFakeFiles({ clock });
 *   await store.files.put({ key, body, content_type });
 *   await store.fetch(await store.files.downloadLink(key, { name, lasts_seconds: 300 }))
 *   await store.fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'image/png' }, body })
 *
 * Its addresses are signed and run out by the clock it is given, as R2's do, and `fetch` answers them as R2
 * would. They name a host of R2, so that the platform takes them for its own.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import type { FileStore, StoredFile } from '@superseo/api-contract/ports';

export interface FakeStoredFile {
  readonly content_type: string;
  readonly body: Buffer;
}

export interface FakeDownload {
  readonly key: string;
  readonly name: string;
  readonly caller: string | null;
  readonly lasts_seconds: number;
}

export function createFakeFiles(options: { clock: { now(): Date }; account?: string; bucket?: string }) {
  const { clock, account = 'account', bucket = 'files' } = options;
  const origin = `https://${account}.r2.cloudflarestorage.com`;
  const secret = 'the signing key of the file store of a test';
  const kept = new Map<string, FakeStoredFile>();
  const putAt = new Map<string, Date>();
  const downloads: FakeDownload[] = [];
  let failing = 0;

  const reachable = () => {
    if (failing === 0) return;
    failing -= 1;
    throw new Error('The file store did not answer');
  };

  const signature = (method: string, url: URL) => {
    const signed = [...url.searchParams].filter(([name]) => name !== 'X-Amz-Signature').sort();
    return createHmac('sha256', secret)
      .update(`${method} ${url.pathname} ${JSON.stringify(signed)}`)
      .digest('hex');
  };

  function address(method: 'GET' | 'PUT', key: string, lasts_seconds: number, more: Record<string, string>) {
    const url = new URL(`${origin}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
    for (const [name, value] of Object.entries(more)) url.searchParams.set(name, value);
    url.searchParams.set('X-Amz-Date', String(clock.now().getTime()));
    url.searchParams.set('X-Amz-Expires', String(lasts_seconds));
    url.searchParams.set('X-Amz-Signature', signature(method, url));
    return url.href;
  }

  const info = (key: string, file: FakeStoredFile): StoredFile => ({
    key,
    content_type: file.content_type,
    size_bytes: file.body.length,
  });

  const files = {
    async put({ key, body, content_type }: Parameters<FileStore['put']>[0]): Promise<StoredFile> {
      reachable();
      const parts: Uint8Array[] = [];
      for await (const part of body instanceof Uint8Array ? [body] : body) parts.push(part);
      const file = { content_type, body: Buffer.concat(parts) };
      kept.set(key, file);
      putAt.set(key, clock.now());
      return info(key, file);
    },
    async head(key: string): Promise<StoredFile | null> {
      reachable();
      const file = kept.get(key);
      return file === undefined ? null : info(key, file);
    },
    async get(key: string) {
      reachable();
      const file = kept.get(key);
      if (file === undefined) return null;
      return { ...info(key, file), body: Readable.from([file.body]) as AsyncIterable<Uint8Array> };
    },
    async remove(key: string): Promise<void> {
      reachable();
      kept.delete(key);
    },
    async removeArea(orgId: string, area: string, before: Date): Promise<number> {
      reachable();
      const old = [...kept.keys()].filter(
        (key) => key.startsWith(`org/${orgId}/${area}/`) && (putAt.get(key) ?? before) < before,
      );
      for (const key of old) kept.delete(key);
      return old.length;
    },
    async removeOrganization(orgId: string): Promise<number> {
      reachable();
      if (!/^[0-9a-f-]{36}$/i.test(orgId)) throw new Error(`Not an organization: ${orgId}`);
      const theirs = [...kept.keys()].filter((key) => key.startsWith(`org/${orgId}/`));
      for (const key of theirs) kept.delete(key);
      return theirs.length;
    },
    async downloadLink(
      key: string,
      as: { name: string; lasts_seconds: number; caller?: string },
    ): Promise<string> {
      downloads.push({ key, name: as.name, caller: as.caller ?? null, lasts_seconds: as.lasts_seconds });
      return address('GET', key, as.lasts_seconds, {
        'response-content-disposition': `attachment; filename="${as.name}"`,
        ...(as.caller === undefined ? {} : { 'x-superseo-caller': as.caller }),
      });
    },
    async uploadLink(
      key: string,
      as: { content_type: string; size_bytes: number; lasts_seconds: number },
    ): Promise<string> {
      return address('PUT', key, as.lasts_seconds, {
        'content-type': as.content_type,
        'content-length': String(as.size_bytes),
      });
    },
  } satisfies FileStore & {
    head(key: string): Promise<StoredFile | null>;
    removeArea(orgId: string, area: string, before: Date): Promise<number>;
    removeOrganization(orgId: string): Promise<number>;
  };

  /** Answers a signed address as the store would: 403 for one that was changed or has run out. */
  async function answer(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = (init.method ?? 'GET').toUpperCase();
    const given = Buffer.from(url.searchParams.get('X-Amz-Signature') ?? '');
    const wanted = Buffer.from(signature(method, url));
    const ends =
      Number(url.searchParams.get('X-Amz-Date')) + Number(url.searchParams.get('X-Amz-Expires')) * 1000;
    if (
      url.origin !== origin ||
      given.length !== wanted.length ||
      !timingSafeEqual(given, wanted) ||
      clock.now().getTime() >= ends
    ) {
      return new Response('AccessDenied', { status: 403 });
    }
    const key = url.pathname
      .slice(bucket.length + 2)
      .split('/')
      .map(decodeURIComponent)
      .join('/');
    if (method === 'PUT') {
      const body = Buffer.from(await new Response(init.body).arrayBuffer());
      const content_type = new Headers(init.headers).get('content-type') ?? '';
      if (
        content_type !== url.searchParams.get('content-type') ||
        body.length !== Number(url.searchParams.get('content-length'))
      ) {
        return new Response('SignatureDoesNotMatch', { status: 403 });
      }
      kept.set(key, { content_type, body });
      putAt.set(key, clock.now());
      return new Response(null, { status: 200 });
    }
    const file = kept.get(key);
    if (file === undefined) return new Response('NoSuchKey', { status: 404 });
    return new Response(new Uint8Array(file.body), {
      status: 200,
      headers: {
        'content-type': file.content_type,
        'content-disposition': url.searchParams.get('response-content-disposition') ?? 'attachment',
      },
    });
  }

  return {
    files,
    fetch: answer as typeof fetch,
    kept: kept as ReadonlyMap<string, FakeStoredFile>,
    /** Every download address that was made, first to last. */
    downloads: downloads as readonly FakeDownload[],
    /** The next calls of the store fail, as when it cannot be reached. */
    fail(times = 1): void {
      failing = times;
    },
  };
}
export type FakeFiles = ReturnType<typeof createFakeFiles>;
