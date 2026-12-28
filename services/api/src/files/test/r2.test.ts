/** What is sent to R2, and what the signed addresses say. The S3 client's own requests are read, not sent. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestClock } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createLocalFileStore } from '../local.ts';
import { callerParameter, createR2Store, parseR2Key, type R2Options } from '../r2.ts';
import { contentDisposition, organizationPrefix } from '../store.ts';

interface Sent {
  method: string;
  hostname: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
}

const org = '11111111-1111-4111-8111-111111111111';

function store(answer: (sent: Sent) => { status: number; body?: string; headers?: Record<string, string> }) {
  const sent: Sent[] = [];
  const requestHandler = {
    async handle(request: Sent) {
      sent.push(request);
      const { status, body = '', headers = {} } = answer(request);
      const { Readable } = await import('node:stream');
      return { response: { statusCode: status, headers, body: Readable.from([Buffer.from(body)]) } };
    },
  } as unknown as NonNullable<R2Options['requestHandler']>;
  return {
    sent,
    files: createR2Store({
      account: 'acct',
      bucket: 'superseo-files',
      credentials: () => ({ accessKeyId: 'AKID', secretAccessKey: 'secret' }),
      clock: createTestClock(),
      requestHandler,
    }),
  };
}

describe('R2', () => {
  test('puts, reads and removes by the key, at the account endpoint', async () => {
    const { sent, files } = store(({ method }) =>
      method === 'GET'
        ? { status: 200, body: 'hello', headers: { 'content-type': 'text/plain', 'content-length': '5' } }
        : { status: 200 },
    );
    const key = `org/${org}/upload/a`;
    expect(await files.put({ key, body: Buffer.from('hello'), content_type: 'text/plain' })).toEqual({
      key,
      content_type: 'text/plain',
      size_bytes: 5,
    });
    const found = await files.get(key);
    const parts: Uint8Array[] = [];
    for await (const part of found?.body ?? []) parts.push(part);
    expect(Buffer.concat(parts).toString()).toBe('hello');
    await files.remove(key);
    expect(sent.map(({ method }) => method)).toEqual(['PUT', 'GET', 'DELETE']);
    expect(sent[0]?.hostname).toBe('acct.r2.cloudflarestorage.com');
    expect(sent[0]?.path).toBe(`/superseo-files/${key}`);
  });

  test('a file that is not there is null, and another fault is a fault', async () => {
    const missing = store(() => ({ status: 404 }));
    expect(await missing.files.get('org/a')).toBeNull();
    expect(await missing.files.head('org/a')).toBeNull();
    const broken = store(() => ({ status: 403 }));
    await expect(broken.files.head('org/a')).rejects.toThrow();
  });

  test('removes every file of one organization, list after list', async () => {
    let lists = 0;
    const { sent, files } = store(({ query, method }) => {
      if (method === 'POST') return { status: 200, body: '<DeleteResult/>' };
      lists += 1;
      const keys = lists === 1 ? [`org/${org}/a`, `org/${org}/b`] : [];
      const contents = keys.map((key) => `<Contents><Key>${key}</Key></Contents>`).join('');
      expect(query.prefix).toBe(`org/${org}/`);
      return { status: 200, body: `<ListBucketResult>${contents}</ListBucketResult>` };
    });
    expect(await files.removeOrganization(org)).toBe(2);
    expect(sent.map(({ method }) => method)).toEqual(['GET', 'POST', 'GET']);
  });

  test('removes what is old in one area, over the pages of its list', async () => {
    const file = (key: string, at: string) =>
      `<Contents><Key>org/${org}/read/${key}</Key><LastModified>${at}</LastModified></Contents>`;
    const { sent, files } = store(({ method, query }) => {
      if (method !== 'GET') return { status: 200, body: '<DeleteResult/>' };
      expect(query.prefix).toBe(`org/${org}/read/`);
      const first = query['continuation-token'] === undefined;
      const list = first
        ? `<IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken>${file('a', '2027-01-10T00:00:00.000Z')}${file('b', '2027-01-12T08:00:00.000Z')}`
        : file('c', '2027-01-09T00:00:00.000Z');
      return { status: 200, body: `<ListBucketResult>${list}</ListBucketResult>` };
    });
    expect(await files.removeArea(org, 'read', new Date('2027-01-11T09:00:00Z'))).toBe(2);
    expect(sent.map(({ method }) => method)).toEqual(['GET', 'POST', 'GET', 'POST']);
  });

  test('refuses to remove by anything that is not one organization', async () => {
    const { sent, files } = store(() => ({ status: 200 }));
    await expect(files.removeOrganization('')).rejects.toThrow('Not an organization');
    expect(() => organizationPrefix('a/../b')).toThrow();
    expect(sent).toEqual([]);
  });

  test('a download address lasts as asked and names the caller inside its signature', async () => {
    const { files } = store(() => ({ status: 200 }));
    const link = new URL(
      await files.downloadLink(`org/${org}/export/a`, {
        name: 'leads "Q1".csv',
        lasts_seconds: 300,
        caller: 'login:abc',
      }),
    );
    expect(link.origin).toBe('https://acct.r2.cloudflarestorage.com');
    expect(link.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(link.searchParams.get('X-Amz-Date')).toBe('20270112T090000Z');
    expect(link.searchParams.get(callerParameter)).toBe('login:abc');
    expect(link.searchParams.get('response-content-disposition')).toBe(contentDisposition('leads "Q1".csv'));
    expect(link.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    const other = new URL(
      await files.downloadLink(`org/${org}/export/a`, {
        name: 'leads "Q1".csv',
        lasts_seconds: 300,
        caller: 'login:xyz',
      }),
    );
    expect(other.searchParams.get('X-Amz-Signature')).not.toBe(link.searchParams.get('X-Amz-Signature'));
  });

  test('an upload address holds the type and the size in its signature', async () => {
    const { files } = store(() => ({ status: 200 }));
    const link = new URL(
      await files.uploadLink(`org/${org}/upload/a`, {
        content_type: 'image/png',
        size_bytes: 12,
        lasts_seconds: 300,
      }),
    );
    expect(link.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
  });

  test('the key file holds the two values, and a wrong one says nothing of itself', () => {
    expect(parseR2Key('{"access_key_id":"a","secret_access_key":"b"}')).toEqual({
      accessKeyId: 'a',
      secretAccessKey: 'b',
    });
    expect(() => parseR2Key('very-secret')).toThrow(/^R2_KEY_FILE holds no JSON object/);
  });
});

describe('local development file store', () => {
  const withStore = async (run: (files: ReturnType<typeof createLocalFileStore>) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), 'superseo-local-files-'));
    try {
      const files = createLocalFileStore({
        root: dir,
        account: 'development',
        bucket: 'files',
        clock: createTestClock(),
      });
      await run(files);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test('puts, reads, heads and removes bytes and streams without prefix collisions', async () => {
    await withStore(async (files) => {
      const leaf = `org/${org}/a`;
      const nested = `org/${org}/a/b`;
      expect(await files.head(leaf)).toBeNull();
      expect(await files.get(leaf)).toBeNull();

      expect(await files.put({ key: leaf, body: Buffer.from('leaf'), content_type: 'text/plain' })).toEqual({
        key: leaf,
        content_type: 'text/plain',
        size_bytes: 4,
      });
      async function* stream() {
        yield Buffer.from('hel');
        yield Buffer.from('lo');
      }
      expect(await files.put({ key: nested, body: stream(), content_type: 'text/plain' })).toEqual({
        key: nested,
        content_type: 'text/plain',
        size_bytes: 5,
      });

      const read = async (key: string) => {
        const found = await files.get(key);
        const chunks: Uint8Array[] = [];
        for await (const chunk of found?.body ?? []) chunks.push(chunk);
        return Buffer.concat(chunks).toString('utf8');
      };
      expect(await read(leaf)).toBe('leaf');
      expect(await read(nested)).toBe('hello');
      expect(await files.head(leaf)).toEqual({ key: leaf, content_type: 'text/plain', size_bytes: 4 });

      await files.remove(leaf);
      await files.remove(leaf);
      expect(await files.head(leaf)).toBeNull();
      expect(await read(nested)).toBe('hello');
    });
  });

  test('removes by area and by organization, refusing invalid organization ids', async () => {
    await withStore(async (files) => {
      const otherOrg = '22222222-2222-4222-8222-222222222222';
      await files.put({ key: `org/${org}/read/one`, body: Buffer.from('1'), content_type: 'text/plain' });
      await files.put({ key: `org/${org}/export/two`, body: Buffer.from('2'), content_type: 'text/plain' });
      await files.put({
        key: `org/${otherOrg}/read/three`,
        body: Buffer.from('3'),
        content_type: 'text/plain',
      });

      await expect(files.removeOrganization('not-a-uuid')).rejects.toThrow('Not an organization');
      expect(await files.removeArea(org, 'read', new Date('2027-01-13T00:00:00Z'))).toBe(1);
      expect(await files.head(`org/${org}/read/one`)).toBeNull();
      expect(await files.head(`org/${org}/export/two`)).not.toBeNull();
      expect(await files.removeOrganization(org)).toBe(1);
      expect(await files.head(`org/${org}/export/two`)).toBeNull();
      expect(await files.head(`org/${otherOrg}/read/three`)).not.toBeNull();
    });
  });

  test('builds signed download and upload links matching the R2 shape', async () => {
    await withStore(async (files) => {
      const download = new URL(
        await files.downloadLink(`org/${org}/export/a`, {
          name: 'leads "Q1".csv',
          lasts_seconds: 300,
          caller: 'login:abc',
        }),
      );
      expect(download.origin).toBe('https://development.r2.cloudflarestorage.com');
      expect(download.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(download.searchParams.get('X-Amz-Date')).toBe('20270112T090000Z');
      expect(download.searchParams.get(callerParameter)).toBe('login:abc');
      expect(download.searchParams.get('response-content-disposition')).toBe(
        contentDisposition('leads "Q1".csv'),
      );
      expect(download.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);

      const upload = new URL(
        await files.uploadLink(`org/${org}/upload/a`, {
          content_type: 'image/png',
          size_bytes: 12,
          lasts_seconds: 300,
        }),
      );
      expect(upload.searchParams.get('content-type')).toBe('image/png');
      expect(upload.searchParams.get('content-length')).toBe('12');
      expect(upload.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    });
  });
});
