/** What a session of `asset.capture_start` is told to record, and what becomes of its files. Chapter 11 section 5.5. */
import { json } from '@superseo/db';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildCaptureScript } from '@superseo/testing/builders/stores_oss';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { deviceOf } from '../../domain/browser/captures.ts';
import { codonic } from '../../testing.ts';
import { cloudOf, createLiveApp, endAll, type LiveApp } from './world.ts';

const org_id = codonic.id;
const job = { kind: 'job', app: 'app' } as const;
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
afterEach(async () => {
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);
const file = (id = '') => live.app.find('files', id);
const phone = { kind: 'screenshot', store: 'google_play', width_px: 1080, height_px: 1920 } as const;
const video = { kind: 'preview_video', store: 'app_store', width_px: 886, height_px: 1920 } as const;

/** A scene in two languages and as a video, whose recording was started. */
async function started(more: object = {}) {
  const { build } = live.app;
  const { id: product_id } = await buildProduct(build, { org_id });
  const url = `https://demo-${build.next()}.pad.dev/app`;
  const demo = await buildProductSource(build, { org_id, product_id, kind: 'site', is_demo: true, url });
  const script = await buildCaptureScript(build, {
    org_id,
    product_id,
    demo_source_id: demo.id,
    steps: json([{ text: 'Open the canvas' }, { text: 'Draw one line', still: true }]) as never,
    sizes: json([phone, video]) as never,
    languages: ['en-US', 'de-DE'],
    duration_seconds: 20,
    ...more,
  });
  const made = await live.app.as.member.ok('asset.capture_start', { capture_script_id: script.id });
  await live.port.wake(org_id);
  return { ...made, url, script_id: script.id };
}
const runEnds = (id: string, state: string) =>
  live.app.owner.transaction(job, (trx) =>
    trx
      .updateTable('runs')
      .set({ state, finished_at: live.app.clock.now() } as never)
      .where('id', '=', id)
      .execute(),
  );
type Cloud = Awaited<ReturnType<typeof cloudOf>>;
/** As the broker does it: asks where, puts it there, and says so. */
async function brings(cloud: Cloud, session_id: string, file_id: string, was_open = false) {
  const content_type = (await file(file_id))?.content_type as 'image/png' | 'video/mp4';
  const body = Buffer.from(`the file ${file_id}`);
  const size_bytes = body.length;
  const to = await cloud.report('capture_upload', {
    session_id,
    file_id,
    content_type,
    size_bytes,
    was_open,
  });
  if (!to.may) return to.why;
  const headers = { 'content-type': content_type, 'content-length': String(size_bytes) };
  expect((await live.app.fakes.files.fetch(to.link, { method: 'PUT', headers, body })).ok).toBe(true);
  await cloud.report('capture_stored', { session_id, file_id, size_bytes });
  return 'stored';
}

it('lays out the page as the device of the store does', () => {
  const at = (width_px: number, height_px: number, store: string | null, store_size: string | null = null) =>
    deviceOf({ width_px, height_px, store, store_size } as never);
  expect(at(1320, 2868, 'app_store', 'iPhone 6.9-inch')).toEqual({ scale: 3, is_mobile: true });
  expect(at(886, 1920, 'app_store')).toEqual({ scale: 2, is_mobile: true });
  expect(at(2752, 2064, 'app_store', 'iPad 13-inch')).toEqual({ scale: 2, is_mobile: true });
  expect(at(2880, 1800, 'app_store', 'Mac')).toEqual({ scale: 2, is_mobile: false });
  expect(at(1280, 800, 'chrome_web_store')).toEqual({ scale: 1, is_mobile: false });
  expect(at(1081, 1921, 'google_play'), 'points of the page are whole').toEqual({
    scale: 1,
    is_mobile: true,
  });
});

it('tells the broker each file, and marks a file as ready when it lies in the store', async () => {
  const cloud = await cloudOf(live);
  const { session_id, files, url, run_id } = await started();
  await inState(session_id, 'running');
  const open = cloud.askedFor('session_open').at(-1);
  expect(open?.start_at).toBe(url);
  expect(open?.capture).toEqual({
    address: url,
    picture: 'end',
    duration_seconds: 20,
    takes: files.map(({ file_id, kind, locale, width_px, height_px }) => ({
      file_id,
      content_type: kind === 'preview_video' ? 'video/mp4' : 'image/png',
      width: width_px,
      height: height_px,
      scale: kind === 'preview_video' ? 2 : 3,
      is_mobile: true,
      language: locale,
    })),
  });
  expect(files.map(({ locale }) => locale)).toEqual(['en-US', 'de-DE', 'en-US', 'de-DE']);

  const [first, second, third, last] = files.map(({ file_id }) => file_id);
  expect(await brings(cloud, session_id, first as string)).toBe('stored');
  expect(await file(first)).toMatchObject({
    state: 'ready',
    run_id,
    size_bytes: expect.anything(),
    ready_at: expect.any(Date),
  });
  // What is said twice is done once, and a file that is there is not written again.
  expect(await brings(cloud, session_id, first as string)).toContain('Nobody waits');

  // Nothing is ready that is not in the store as it was said.
  const lie = { session_id, file_id: second as string, size_bytes: 999 };
  await expect(cloud.report('capture_stored', lie)).rejects.toThrow('not in the store');
  expect(await file(second)).toMatchObject({ state: 'preparing' });

  // The goal is met, and the session closes with the take that was open.
  await brings(cloud, session_id, third as string);
  await runEnds(run_id, 'done');
  cloud.settings.closes = false;
  await live.passUntil(async () => (await session(session_id))?.state === 'closing', 30_000);
  expect(await brings(cloud, session_id, last as string, true)).toBe('stored');
  cloud.settings.closes = true;
  await live.passUntil(async () => (await session(session_id))?.state === 'finished', 60_000);
  await live.passUntil(async () => (await file(second))?.state === 'failed', 30_000);
  expect(await file(second)).toMatchObject({ failed_reason: expect.stringContaining('session ended') });
  expect(await file(last)).toMatchObject({ state: 'ready' });
});

it('takes the last page that was looked at where the still is in the middle', async () => {
  const cloud = await cloudOf(live);
  const steps = [{ text: 'Open the canvas', still: true }, { text: 'Close it' }];
  const { session_id } = await started({ steps: json(steps) });
  await inState(session_id, 'running');
  expect(cloud.askedFor('session_open').at(-1)?.capture?.picture).toBe('last_look');
});

it('takes no half of a scene, and fails what did not come', async () => {
  const cloud = await cloudOf(live);
  const { session_id, files, run_id, script_id } = await started();
  await inState(session_id, 'running');
  const [first, second] = files.map(({ file_id }) => file_id);
  await brings(cloud, session_id, first as string);
  cloud.settings.closes = false;
  await live.app.as.member.ok('browser.session_close', { session_id });
  await live.port.wake(org_id);
  expect(await brings(cloud, session_id, second as string, true)).toContain('Nobody waits');
  cloud.settings.closes = true;
  await live.passUntil(async () => (await session(session_id))?.state === 'stopped', 60_000);
  await live.passUntil(async () => (await file(second))?.state === 'failed', 30_000);
  const states = await Promise.all(files.map(async ({ file_id }) => (await file(file_id))?.state));
  expect(states).toEqual(['ready', 'failed', 'failed', 'failed']);
  await runEnds(run_id, 'done');
  expect(await live.app.find('capture_scripts', script_id)).toMatchObject({
    last_run_error: expect.stringContaining('Not every size and language'),
  });
});

it('fails the files of a run that ended before its browser was there', async () => {
  const { session_id, files, run_id } = await started();
  expect(await session(session_id)).toMatchObject({ state: 'queued' });
  await runEnds(run_id, 'failed');
  await live.passUntil(async () => (await file(files[0]?.file_id))?.state === 'failed', 60_000);
  for (const { file_id } of files) expect(await file(file_id)).toMatchObject({ state: 'failed' });
});

it('gives a file to no other session', async () => {
  const cloud = await cloudOf(live);
  const [mine, other] = [await started(), await started()];
  await inState(mine.session_id, 'running');
  expect(await brings(cloud, mine.session_id, other.files[0]?.file_id as string)).toContain('Nobody waits');
});
