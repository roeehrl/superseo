/** Recording a scene of a capture plan: one file for each size and language. Chapter 11 section 5.5. */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { systemClock } from '@superseo/api-contract/primitives';
import type { CaptureTake, CaptureToMake } from '@superseo/browser-protocol';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { type Answer, createSite, type Site } from './site.ts';
import { createSessionWorld, hasJail, programsOf, type SessionWorld, until } from './world.ts';

// Each of them starts a browser in its jail, which only Linux has.
const it = test.runIf(hasJail);

const address = 'https://demo.example/app';
const fileId = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const colours = { '/app': '#ff0000', '/drawn': '#00ff00', '/shared': '#0000ff' } as const;
let site: Site;
let world: SessionWorld | null = null;
/** What each opening of the scene found in the browser. */
let seen: string[] = [];

beforeAll(async () => {
  site = await createSite(({ host, path, method, body, headers }): Answer | string | null => {
    if (method === 'POST') {
      seen.push(body);
      return 'noted';
    }
    if (path === '/start') {
      return { status: 302, headers: { location: 'https://www.demo.example/app' }, body: '' };
    }
    const colour = colours[path as keyof typeof colours];
    if (colour === undefined) return null;
    return {
      headers: { 'set-cookie': 'known=yes; Path=/; Secure' },
      body: `<!doctype html><html lang="en"><head><title>${path}</title><meta name="viewport" content="width=device-width">
<style>body{margin:0;background:${colour};height:3000px}</style></head><body>
<h1>${path}</h1><a href="/drawn">Draw</a> <a href="/shared">Share</a>
<script>if(location.pathname==='/app')fetch('/seen',{method:'POST',body:JSON.stringify([innerWidth,devicePixelRatio,navigator.language,${JSON.stringify(headers['accept-language'] ?? '')},document.cookie.includes('again'),localStorage.length+sessionStorage.length,'${host}'])});
document.cookie='again=yes; path=/; secure';localStorage.a='1';sessionStorage.a='1'</script></body></html>`,
    };
  });
});
afterEach(async () => {
  await world?.end();
  [world, seen] = [null, []];
});
afterAll(() => site?.close());

const still = (n: number, given: Partial<CaptureTake> = {}): CaptureTake => ({
  file_id: fileId(n),
  content_type: 'image/png',
  width: 1080,
  height: 1920,
  scale: 3,
  is_mobile: true,
  language: 'en-US',
  ...given,
});
async function record(capture: Partial<CaptureToMake> & Pick<CaptureToMake, 'takes'>) {
  const made = await createSessionWorld(site, {
    open: {
      allow_list: ['demo.example'],
      start_at: capture.address ?? address,
      capture: { address, steps: 3, still: null, duration_seconds: null, ...capture },
    },
  });
  world = made;
  const { answers } = made.platform;
  answers.capture_upload = ({ file_id }) => ({
    may: true,
    link: `https://files.example/${file_id}`,
    expires_at: '2027-01-12T10:00:00.000Z',
  });
  await made.isUp();
  return made;
}
const open = (made: SessionWorld) => made.read({ kind: 'open', address });
async function follow(made: SessionWorld, name: 'Draw' | 'Share', origin = 'https://demo.example') {
  const { tree } = await made.read({ kind: 'look' });
  const line = tree.split('\n').find((one) => one.includes(name)) ?? '';
  const element = /\b(e\d+)\b/.exec(line)?.[1] ?? '';
  const to = { Draw: 'drawn', Share: 'shared' }[name];
  await made.read({ kind: 'follow_link', element, address: `${origin}/${to}` });
}
const fileOf = (made: SessionWorld, n: number) => made.files.get(`https://files.example/${fileId(n)}`);
/** The size of a picture or of a video, and the colour near its lower corner at a time. */
function shown(made: SessionWorld, n: number, at = 0) {
  const file = fileOf(made, n);
  if (file === undefined) throw new Error(`There is no file ${n}`);
  const path = join(made.work, `seen-${n}`);
  writeFileSync(path, file);
  const { ffmpeg } = programsOf(site);
  const [r = 0, g = 0, b = 0] = execFileSync(
    ffmpeg,
    ['-loglevel', 'error', '-ss', String(at), '-i', path, '-frames:v', '1'].concat([
      ...['-vf', 'crop=2:2:in_w-10:in_h-10,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    ]),
  );
  return r > 200 ? 'app' : g > 200 ? 'drawn' : b > 200 ? 'shared' : `${r} ${g} ${b}`;
}
const pngSize = (file?: Buffer) => [file?.readUInt32BE(16), file?.readUInt32BE(20)];
function about(made: SessionWorld, n: number) {
  const path = join(made.work, `about-${n}`);
  writeFileSync(path, fileOf(made, n) ?? '');
  const said = execFileSync(
    'ffprobe',
    ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path],
    { encoding: 'utf8' },
  );
  const { streams, format } = JSON.parse(said) as {
    streams: Record<string, unknown>[];
    format: { duration: string };
  };
  return { streams, seconds: Number(format.duration) };
}

it('gives one picture for each size and language, each in a browser that knows nothing of the one before', async () => {
  const made = await record({
    takes: [
      still(1),
      still(2, { language: 'de-DE' }),
      still(3, { width: 2880, height: 1800, scale: 2, is_mobile: false, language: null }),
    ],
  });
  for (let take = 0; take < 3; take += 1) {
    await open(made);
    await follow(made, 'Draw');
  }
  // The two that are over are there while the third is worked.
  await until(() => made.platform.of('capture_stored').length === 2);
  await made.session.close();
  const uploads = made.platform.of('capture_upload');
  expect(uploads.map(({ file_id, was_open }) => [file_id, was_open])).toEqual([
    [fileId(1), false],
    [fileId(2), false],
    [fileId(3), true],
  ]);
  expect(made.platform.of('capture_stored').map(({ file_id, size_bytes }) => [file_id, size_bytes])).toEqual(
    [1, 2, 3].map((n) => [fileId(n), fileOf(made, n)?.length]),
  );
  expect([1, 2, 3].map((n) => pngSize(fileOf(made, n)))).toEqual([
    [1080, 1920],
    [1080, 1920],
    [2880, 1800],
  ]);
  expect([1, 2, 3].map((n) => shown(made, n))).toEqual(['drawn', 'drawn', 'drawn']);
  // The files are ready before the platform hears that the session is over.
  const names = made.platform.told.map(({ name }) => name);
  expect(names.lastIndexOf('capture_stored')).toBeLessThan(names.indexOf('closed'));

  const found = seen.map((one) => JSON.parse(one) as [number, number, string, string, boolean, number]);
  // The first page is opened by the broker, and once more by the Operator that begins.
  expect(found.map(([width, points]) => [width, points])).toEqual([
    [360, 3],
    [360, 3],
    [360, 3],
    [1440, 2],
  ]);
  expect(found[1]?.[2]).toBe('en-US');
  expect(found[2]?.[2]).toBe('de-DE');
  expect(found[2]?.[3]).toMatch(/^de-DE/);
  expect(found.map(([, , , , cookie, kept]) => [cookie, kept])).toEqual([
    [false, 0],
    [false, 0],
    [false, 0],
    [false, 0],
  ]);
});

describe('a still in the middle of the scene', () => {
  // Open the canvas. Draw one line, with a still after it. Share it.
  const still_ = { after_steps: 1 };

  it('is the page where the script takes it, whatever is looked at before and behind it', async () => {
    const made = await record({ still: still_, takes: [still(1), still(2)] });
    await made.read({ kind: 'look' });
    await follow(made, 'Draw');
    await made.read({ kind: 'look' });
    await follow(made, 'Share');
    await made.read({ kind: 'look' });
    await open(made);
    // Nobody looked behind the first page of the second one, so nobody took its still.
    await made.read({ kind: 'look' });
    await made.read({ kind: 'open', address: 'https://demo.example/shared' });
    await made.session.close();
    expect(shown(made, 1)).toBe('drawn');
    expect(made.platform.of('capture_upload').map(({ file_id }) => file_id)).toEqual([fileId(1)]);
  });

  it('is the one that the Operator names, however many steps it needed', async () => {
    const made = await record({ still: still_, takes: [still(1)] });
    await follow(made, 'Draw');
    await made.read({ kind: 'look' });
    await follow(made, 'Share');
    await made.read({ kind: 'look', still: true });
    await made.read({ kind: 'open', address: 'https://demo.example/drawn' });
    await made.read({ kind: 'look' });
    await made.session.close();
    expect(shown(made, 1)).toBe('shared');
  });

  it('may be of the page as it opens', async () => {
    const made = await record({ still: { after_steps: 0 }, steps: 2, takes: [still(1)] });
    await made.read({ kind: 'look' });
    await follow(made, 'Draw');
    await made.session.close();
    expect(shown(made, 1)).toBe('app');
  });
});

describe('the first take', () => {
  it('needs nothing but the page, where the scene is no more than that', async () => {
    const made = await record({ steps: 1, takes: [still(1)] });
    await made.session.close();
    expect(shown(made, 1)).toBe('app');
  });

  it('was worked by a look alone, and the next opening begins the next one', async () => {
    const made = await record({ steps: 1, takes: [still(1), still(2, { language: 'de-DE' })] });
    await made.read({ kind: 'look' });
    await open(made);
    await made.session.close();
    expect(made.platform.of('capture_stored').map(({ file_id }) => file_id)).toEqual([fileId(1), fileId(2)]);
    expect(seen.map((one) => (JSON.parse(one) as unknown[])[2])).toEqual(['en-US', 'de-DE']);
  });

  it('goes on when its page is opened once more before anything was done on it', async () => {
    const made = await record({ takes: [still(1), still(2)] });
    await made.read({ kind: 'look' });
    await open(made);
    await follow(made, 'Draw');
    await open(made);
    await follow(made, 'Share');
    await made.session.close();
    expect([1, 2].map((n) => shown(made, n))).toEqual(['drawn', 'shared']);
  });

  it('is filmed from its first page on, also when the Operator does not open it', async () => {
    const video = { content_type: 'video/mp4', width: 640, height: 400, scale: 1, is_mobile: false } as const;
    const made = await record({ takes: [still(1, video)] });
    await follow(made, 'Draw');
    await made.session.close();
    expect(shown(made, 1, 0.3)).toBe('app');
    expect(shown(made, 1, about(made, 1).seconds - 0.3)).toBe('drawn');
  });
});

it('begins each take without what another site left, where the address of the scene leads to one', async () => {
  const start = 'https://demo.example/start';
  const made = await record({ address: start, takes: [still(1), still(2)] });
  await follow(made, 'Draw', 'https://www.demo.example');
  await made.read({ kind: 'open', address: start });
  await follow(made, 'Draw', 'https://www.demo.example');
  await made.session.close();
  const found = seen.map((one) => JSON.parse(one) as unknown[]);
  expect(found.map((one) => one.slice(4))).toEqual([
    [false, 0, 'www.demo.example'],
    [false, 0, 'www.demo.example'],
  ]);
  expect(made.platform.of('capture_stored')).toHaveLength(2);
});

it('films the whole scene at its size, without the time between two steps', async () => {
  const video = { content_type: 'video/mp4', width: 886, height: 1920, scale: 2 } as const;
  const made = await record({ takes: [still(1, video)] });
  const from = systemClock.now().getTime();
  await open(made);
  await systemClock.wait(3_000);
  await follow(made, 'Draw');
  await systemClock.wait(3_000);
  await follow(made, 'Share');
  const took = (systemClock.now().getTime() - from) / 1000;
  await made.session.close();
  const { streams, seconds } = about(made, 1);
  expect(streams).toMatchObject([
    { codec_name: 'h264', pix_fmt: 'yuv420p', width: 886, height: 1920, r_frame_rate: '30/1' },
    { codec_name: 'aac', channels: 2 },
  ]);
  // A second for the first page, and the two steps with a second behind each. Of the six seconds without a step none.
  expect(seconds).toBeGreaterThan(3);
  expect(seconds).toBeLessThan(took - 2);
  expect(shown(made, 1, 0.3)).toBe('app');
  expect(shown(made, 1, seconds - 0.3)).toBe('shared');
});

it('makes a video as long as the scene is said to take', async () => {
  const video = { content_type: 'video/mp4', width: 640, height: 400, scale: 1, is_mobile: false } as const;
  const made = await record({ duration_seconds: 2, takes: [still(1, video), still(2, video)] });
  await open(made);
  await follow(made, 'Draw');
  await follow(made, 'Share');
  await open(made);
  await made.session.close();
  for (const n of [1, 2]) {
    expect(about(made, n).seconds).toBeGreaterThan(1.8);
    expect(about(made, n).seconds).toBeLessThan(2.2);
  }
  expect(shown(made, 1, 1.9)).toBe('shared');
  expect(shown(made, 2, 1.9)).toBe('app');
});

it('brings nothing that the platform does not want, and tries again what was not answered', async () => {
  const made = await record({ takes: [still(1), still(2)] });
  const asked: string[] = [];
  made.platform.answers.capture_upload = ({ file_id }) => {
    asked.push(file_id);
    if (file_id === fileId(2)) return { may: false, why: 'Nobody waits for this file any more' };
    if (asked.length === 1) throw new Error('The line fell');
    return { may: true, link: `https://files.example/${file_id}`, expires_at: '2027-01-12T10:00:00.000Z' };
  };
  await open(made);
  await open(made);
  await until(() => made.platform.of('capture_stored').length === 1);
  await made.session.close();
  expect(asked.filter((id) => id === fileId(2))).toHaveLength(1);
  expect(made.platform.of('capture_stored').map(({ file_id }) => file_id)).toEqual([fileId(1)]);
  expect(fileOf(made, 2)).toBeUndefined();
});
