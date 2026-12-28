/** Frames of a real video, made here with ffmpeg, over a real database and the store of a test. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildProduct } from '@superseo/testing/builders/product';
import { createFakeFiles, type FakeFiles } from '@superseo/testing/fakes/files';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { codonic, createTestApp, type TestApp } from '../../testing.ts';
import { createMachines } from '../machines/transition.ts';
import { createFramesOf, sampleFrames } from './frames.ts';

const run = promisify(execFile);
let app: TestApp;
let store: FakeFiles;
let directory: string;
let video: Buffer;
let productId: string;

beforeAll(async () => {
  store = createFakeFiles({ clock: { now: () => app.clock.now() } });
  app = await createTestApp({ ports: { files: store.files } });
  productId = (await buildProduct(app.build, { org_id: codonic.id, name: 'Pad' })).id;
  directory = await mkdtemp(join(tmpdir(), 'superseo-test-'));
  const path = join(directory, 'demo.mp4');
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=10'],
    ...['-pix_fmt', 'yuv420p', path],
  ]);
  video = await readFile(path);
}, 60_000);
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
  await app.close();
});

const open = <Result>(work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result> =>
  app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
    work({
      trx,
      caller: { kind: 'job', server: 'main', channel: null, orgId: codonic.id, jobKind: 'asset.demo_check' },
      operation: 'asset.demo_check',
      orgId: codonic.id,
      clock: app.clock,
      ids: { next: () => crypto.randomUUID() },
      emit: () => Promise.reject(new Error('A file has no event')),
      enqueue: () => Promise.reject(new Error('A file queues no job')),
    }),
  );
async function fileOf(content_type: string, body: Buffer) {
  const id = crypto.randomUUID();
  const r2_key = orgFileKey(codonic.id, 'upload', id);
  await store.files.put({ key: r2_key, body, content_type });
  await app.build.row('files', {
    id,
    org_id: codonic.id,
    kind: 'upload',
    state: 'ready',
    name: 'demo',
    r2_key,
    content_type,
    size_bytes: body.length,
    ready_at: app.clock.now(),
  } as never);
  return id;
}
const asset = (file_id: string | null) => ({
  id: crypto.randomUUID(),
  product_id: productId,
  kind: 'preview_video',
  file_id,
  video_url: file_id === null ? 'https://video.example/a' : null,
});
const framesOf = () =>
  createFramesOf({ files: store.files, machines: createMachines({ hard: { agents: true } }) });

test('a stored video gives frames that a model can read, and they are gone once it did', async () => {
  const file_id = await fileOf('video/mp4', video);
  const { files, done } = await framesOf()(open, asset(file_id));
  expect(files).toHaveLength(3);
  const rows = () =>
    open(({ trx }) =>
      trx.selectFrom('files').select(['state', 'content_type', 'r2_key']).where('id', 'in', files).execute(),
    );
  const made = await rows();
  for (const row of made) {
    expect(row).toMatchObject({ state: 'ready', content_type: 'image/jpeg' });
    // The first bytes of a JPEG.
    expect(store.kept.get(row.r2_key)?.body.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  }
  await done();
  expect((await rows()).map(({ state }) => state)).toEqual(['deleted', 'deleted', 'deleted']);
  for (const { r2_key } of made) expect(store.kept.has(r2_key)).toBe(false);
  // The video itself stays.
  expect(store.kept.size).toBeGreaterThan(0);
});

test('when the store fails nothing is left behind, and the job is told', async () => {
  const file_id = await fileOf('video/mp4', video);
  const { put } = store.files;
  let stored = 0;
  const files = {
    ...store.files,
    put: async (file: Parameters<typeof put>[0]) => {
      if (stored++ === 1) throw new Error('The file store did not answer');
      return put(file);
    },
  };
  const before = store.kept.size;
  await expect(
    createFramesOf({ files, machines: createMachines({ hard: { agents: true } }) })(open, asset(file_id)),
  ).rejects.toThrow('did not answer');
  expect(store.kept.size).toBe(before);
  const left = await open(({ trx }) =>
    trx.selectFrom('files').select('state').where('kind', '=', 'capture').execute(),
  );
  expect(new Set(left.map(({ state }) => state))).toEqual(new Set(['deleted']));
});

test('an image is read as it is', async () => {
  const file_id = await fileOf('image/png', Buffer.from('png'));
  const { files, done } = await framesOf()(open, asset(file_id));
  expect(files).toEqual([file_id]);
  await done();
  expect(
    await open(({ trx }) =>
      trx.selectFrom('files').select('state').where('id', '=', file_id).executeTakeFirst(),
    ),
  ).toEqual({ state: 'ready' });
});

test('an address with no file, and a file that is no video, say why nothing can be read', async () => {
  expect(await framesOf()(open, asset(null))).toMatchObject({
    files: [],
    why: expect.stringContaining('address'),
  });
  const broken = await fileOf('video/mp4', Buffer.from('not a video'));
  expect(await framesOf()(open, asset(broken))).toMatchObject({
    files: [],
    why: 'Its file cannot be read as a video.',
  });
});

test('a playlist that calls itself a video opens no other file', async () => {
  const path = join(directory, 'list.mp4');
  await writeFile(path, `#EXTM3U\n#EXTINF:3,\nfile://${join(directory, 'demo.mp4')}\n#EXT-X-ENDLIST\n`);
  expect(await sampleFrames({ path, directory, content_type: 'video/mp4' })).toEqual([]);
});

test('a server without the programs fails, and does not say that the video is bad', async () => {
  const missing = { ffmpeg: 'no-such-program', ffprobe: 'no-such-program' };
  await expect(
    sampleFrames({ path: join(directory, 'demo.mp4'), directory, content_type: 'video/mp4' }, missing),
  ).rejects.toThrow('have to be installed');
});
