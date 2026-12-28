/** What a session of `asset.capture_start` is told to record, and what becomes of its files. Chapter 11 section 5.5. */
import { orgFileKey } from '@superseo/api-contract/ports';
import { json } from '@superseo/db';
import { buildRun, buildRunContent } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildCaptureScript } from '@superseo/testing/builders/stores_oss';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import {
  deviceOf,
  howToRecord,
  openCaptures,
  sharesOf,
  takesInOneSession,
} from '../../domain/browser/captures.ts';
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
/** The run ends, and an Operator that comes to an end says what came of the goal. */
async function runEnds(id: string, state: string, outcome: string | null = null) {
  if (outcome !== null) {
    const content = json({ value: { outcome, why: '' }, partial: false }) as never;
    const said = { org_id, run_id: id, direction: 'output', kind: 'result', content } as const;
    await buildRunContent(live.app.build, said);
  }
  await live.app.owner.transaction(job, (trx) =>
    trx
      .updateTable('runs')
      .set({ state, finished_at: live.app.clock.now() } as never)
      .where('id', '=', id)
      .execute(),
  );
}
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
    steps: 2,
    still: null,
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
  await runEnds(run_id, 'done', 'goal_met');
  cloud.settings.closes = false;
  await live.passUntil(async () => (await session(session_id))?.state === 'closing', 30_000);
  expect(await brings(cloud, session_id, last as string, true)).toBe('stored');
  cloud.settings.closes = true;
  await live.passUntil(async () => (await session(session_id))?.state === 'finished', 60_000);
  await live.passUntil(async () => (await file(second))?.state === 'failed', 30_000);
  expect(await file(second)).toMatchObject({ failed_reason: expect.stringContaining('session ended') });
  expect(await file(last)).toMatchObject({ state: 'ready' });
});

it('says after which step of the scene its still is taken', async () => {
  const cloud = await cloudOf(live);
  const steps = [{ text: 'Open the canvas', still: true }, { text: 'Close it' }];
  const { session_id } = await started({ steps: json(steps) });
  await inState(session_id, 'running');
  expect(cloud.askedFor('session_open').at(-1)?.capture).toMatchObject({
    steps: 2,
    still: { after_steps: 0 },
  });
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

it.each([
  ['the Operator closes it without its goal', { goal_met: false, note: 'The scene broke' }, null],
  ['its run ends without its goal, and leaves it open', null, 'goal_not_met'],
  ['its run ends with a question for a person', null, 'needs_person'],
])('keeps no half scene when %s', async (_, closes, outcome) => {
  const cloud = await cloudOf(live);
  const { session_id, files, run_id } = await started();
  await inState(session_id, 'running');
  cloud.settings.closes = false;
  if (closes === null) await runEnds(run_id, 'done', outcome);
  else {
    const operator = live.app.platformAgent('operator', { runId: run_id });
    await operator.ok('browser.session_close', { session_id, ...closes });
  }
  await live.passUntil(async () => (await session(session_id))?.state === 'closing', 30_000);
  expect(await brings(cloud, session_id, files[0]?.file_id as string, true)).toContain('Nobody waits');
  cloud.settings.closes = true;
  await live.passUntil(async () => (await file(files[0]?.file_id))?.state === 'failed', 60_000);
});

it('opens the site of the demo data alone, and works the scene there as its plan says', async () => {
  const cloud = await cloudOf(live);
  const steps = [
    { text: 'Open the canvas' },
    { text: 'Type "Team sync" as the title' },
    { text: 'Share it' },
  ];
  const product = await buildProduct(live.app.build, { org_id });
  await buildProductSource(live.app.build, { org_id, product_id: product.id, kind: 'site' });
  const { session_id, url, run_id } = await started({ steps: json(steps) });
  await inState(session_id, 'running');
  const { hostname } = new URL(url);
  expect(cloud.askedFor('session_open').at(-1)?.allow_list).toEqual([hostname]);
  expect(await session(session_id)).toMatchObject({ allow_list: [hostname] });

  const operator = live.app.platformAgent('operator', { runId: run_id });
  const act = { session_id, address: url, fields: [], control: null };
  const typed = (value: string) => [{ name: 'Title', value }];
  const pressed = await operator.ok('browser.act', { ...act, control: 'Share' });
  expect(pressed).toMatchObject({ state: 'done', placement_id: null });
  await operator.ok('browser.act', { ...act, fields: typed('Team sync') });
  expect(cloud.askedFor('act')).toMatchObject([
    { address: url, control: 'Share', fields: [] },
    { address: url, control: null, fields: typed('Team sync') },
  ]);
  // Neither what the plan does not say, nor another site.
  expect(await operator.refused('browser.act', { ...act, fields: typed('Buy now') })).toMatchObject({
    reason: 'guardrail',
    field: 'approved_text',
  });
  expect(
    await operator.refused('browser.act', { ...act, address: 'https://elsewhere.example/', control: 'Go' }),
  ).toMatchObject({ reason: 'guardrail', field: 'allow_list' });
  expect(cloud.askedFor('act')).toHaveLength(2);
});

it('gives each session the files that wait for its own run', async () => {
  const cloud = await cloudOf(live);
  const { session_id, files, run_id } = await started();
  const [mine, others] = [files.slice(0, 1), files.slice(1)];
  const other = await live.app.owner.transaction(job, (trx) =>
    trx.selectFrom('runs').selectAll().where('id', '=', run_id).executeTakeFirstOrThrow(),
  );
  const { id: second } = await buildRun(live.app.build, {
    org_id,
    product_id: other.product_id,
    agent_type: 'operator',
  });
  await live.app.owner.transaction(job, (trx) =>
    trx
      .updateTable('files')
      .set({ run_id: second })
      .where(
        'id',
        'in',
        others.map(({ file_id }) => file_id),
      )
      .execute(),
  );
  await inState(session_id, 'running');
  const takes = cloud
    .askedFor('session_open')
    .at(-1)
    ?.capture?.takes.map(({ file_id }) => file_id);
  expect(takes).toEqual(mine.map(({ file_id }) => file_id));
});

it('holds no row of a file while the store is asked for it', async () => {
  const cloud = await cloudOf(live);
  const { session_id, files } = await started();
  await inState(session_id, 'running');
  const file_id = files[0]?.file_id as string;
  const { files: store } = live.app.main.api.ports as unknown as { files: { head(key: string): unknown } };
  const head = store.head.bind(store);
  let isFree = false;
  const asked = vi.spyOn(store, 'head').mockImplementation(async (key: string) => {
    isFree = await live.app.owner.transaction(job, async (trx) => {
      const row = await trx
        .selectFrom('files')
        .select('id')
        .where('id', '=', file_id)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      return row !== undefined;
    });
    return head(key);
  });
  try {
    expect(await brings(cloud, session_id, file_id)).toBe('stored');
  } finally {
    asked.mockRestore();
  }
  expect(isFree).toBe(true);
  expect(await file(file_id)).toMatchObject({ state: 'ready' });
});

it('knows how many files of a scene one session can make, and tells the Operator how', () => {
  // 60 steps and 15 minutes (22 section 14): each step is done and looked at.
  expect(takesInOneSession(5, null)).toBe(6);
  expect(takesInOneSession(5, 300)).toBe(3);
  expect(takesInOneSession(45, null)).toBe(1);
  expect(takesInOneSession(61, null)).toBe(0);
  expect(takesInOneSession(1, 900)).toBe(0);
  const files = Array.from({ length: 16 }, (_, at) => at);
  expect(sharesOf(files, { steps: 5, duration_seconds: null })?.map((share) => share.length)).toEqual([
    6, 6, 4,
  ]);
  expect(sharesOf(files, { steps: 61, duration_seconds: null })).toBeNull();

  const words = howToRecord('https://demo.pad.dev/app', [
    { width_px: 1080, height_px: 1920, locale: 'en-US' },
    { width_px: 1080, height_px: 1920, locale: 'de-DE' },
  ]).join('\n');
  expect(words).toContain('2 files, one after the other:\n1. 1080 by 1920, en-US\n2. 1080 by 1920, de-DE\n');
  expect(words).toContain('Begin each next file by opening https://demo.pad.dev/app again');
  expect(words).toContain('`look` right after that step');
  expect(words).toContain('`goal_met: true`');
});

it('leaves preparing capture files that do not belong to a capture script alone', async () => {
  const { id: product_id } = await buildProduct(live.app.build, { org_id });
  const { id: run_id } = await buildRun(live.app.build, {
    org_id,
    product_id,
    agent_type: 'operator',
    state: 'done',
    finished_at: live.app.clock.now(),
  });
  const standalone = await live.app.build.row('files', {
    org_id,
    product_id,
    run_id,
    kind: 'capture',
    state: 'preparing',
    name: 'Console screenshot',
    r2_key: orgFileKey(org_id, 'capture', `standalone-${live.app.build.next()}`),
    content_type: 'image/jpeg',
  });
  const found = await live.app.owner.transaction(job, (trx) => openCaptures({ trx, orgId: org_id } as never));
  expect(found.map(({ file_id }) => file_id)).not.toContain(standalone.id);
});
