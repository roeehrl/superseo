/** Regression test: `createLayer` forwards `parts.platform` to `createImageReader` for `guard.asset` images. */
import { Readable } from 'node:stream';
import type { Ports } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds } from '@superseo/testing';
import { createBuild } from '@superseo/testing/builders/build';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Parts } from '../../wiring/define.ts';
import { createLayer } from './layer.ts';

const orgId = '00000000-0000-4000-8000-000000000101';
const platformKey = 'platform/evaluations/pictures/guard-asset.png';
const orgKey = `org/${orgId}/captures/private.png`;

let db: TestDatabase;
let platformFileId: string;
let orgFileId: string;
const clock = createTestClock();
const ids = createTestIds(7);

beforeAll(async () => {
  db = await createTestDatabase({ clock });
  const build = createBuild(db.owner, clock);
  await buildOrganization(build, { id: orgId, name: 'Codonic', time_zone: 'Europe/Berlin' });
  const platformFile = await build.row('files', {
    org_id: null,
    kind: 'capture',
    state: 'ready',
    name: 'guard-asset.png',
    r2_key: platformKey,
    content_type: 'image/png',
    size_bytes: 4,
    ready_at: clock.now(),
  });
  const orgFile = await build.row('files', {
    org_id: orgId,
    kind: 'capture',
    state: 'ready',
    name: 'private.png',
    r2_key: orgKey,
    content_type: 'image/png',
    size_bytes: 4,
    ready_at: clock.now(),
  });
  platformFileId = platformFile.id;
  orgFileId = orgFile.id;
});

afterAll(() => db?.drop());

function makeParts(platform: TestDatabase['admin'] | undefined, seen: unknown[]): Parts {
  const bodies = new Map<string, string>([
    [platformKey, 'eval'],
    [orgKey, 'org!'],
  ]);
  const ports = {
    secrets: { openProviderKey: async () => 'sk-ant-test' },
    files: {
      get: async (key: string) => {
        const text = bodies.get(key);
        if (text === undefined) return null;
        return {
          key,
          content_type: 'image/png',
          size_bytes: Buffer.byteLength(text),
          body: Readable.from([Buffer.from(text)]),
        };
      },
    },
    jobs: { add: async () => {} },
  } as unknown as Ports<Trx>;
  const fakeFetch: typeof fetch = async (_input, init) => {
    seen.push(JSON.parse(String(init?.body ?? '{}')));
    const sse = [
      {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
      { type: 'content_block_stop', index: 0 },
      {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: 1 },
      },
      { type: 'message_stop' },
    ]
      .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      .join('');
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return {
    server: 'main',
    config: {} as Parts['config'],
    database: db.api,
    ...(platform === undefined ? {} : { platform }),
    redis: {} as Parts['redis'],
    clock,
    ids,
    log: { warn() {}, error() {}, info() {}, debug() {} } as unknown as Parts['log'],
    fetch: fakeFetch,
    ports,
  };
}

const imageRequest = (file: string) => ({
  model: 'claude-sonnet-4-5',
  system: [],
  messages: [{ role: 'user' as const, parts: [{ type: 'image' as const, file }] }],
  deadlineMs: 5_000,
  trace: { organization: null, run: null, step: null, task: 'guard.asset' },
});

describe('createLayer image reader', () => {
  it('reads platform evaluation images (org_id is null) when parts.platform is set, and never leaks org images', async () => {
    const seen: { messages?: { content?: { type: string; source?: { data?: string } }[] }[] }[] = [];
    const layer = createLayer(makeParts(db.admin, seen));
    const provider = layer.provider('anthropic');
    if (provider === null) throw new Error('expected anthropic provider');

    const result = await provider.generate(imageRequest(platformFileId));
    expect(result.parts).toEqual([{ type: 'text', text: 'ok' }]);
    const sent = seen[0]?.messages?.[0]?.content?.[0];
    expect(sent).toMatchObject({
      type: 'image',
      source: { data: Buffer.from('eval').toString('base64') },
    });

    await expect(provider.generate(imageRequest(orgFileId))).rejects.toThrow('is not there');
  });

  it('cannot read platform evaluation images without parts.platform because of superseo_api RLS', async () => {
    const seen: unknown[] = [];
    const layer = createLayer(makeParts(undefined, seen));
    const provider = layer.provider('anthropic');
    if (provider === null) throw new Error('expected anthropic provider');

    await expect(provider.generate(imageRequest(platformFileId))).rejects.toThrow('is not there');
    expect(seen).toHaveLength(0);
  });
});
