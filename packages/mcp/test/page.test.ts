import { refuse } from '@superseo/api-contract/ops';
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import { expect, test } from 'vitest';
import { connect, createPlatform } from './host.ts';

const run = '0b8f8a52-6f0c-4b8e-9a55-1f2c3d4e5f60';
const target = { screen: 'RunDetail', params: { run } };
const link = `https://app.superseo.example/runs/${run}`;

function page(answer: object | (() => never)) {
  const platform = createPlatform();
  platform.answers({ 'gui.link_set': { view_id: run }, 'gui.intent_send': answer });
  return platform;
}

test('a screen is shown, and marked in the same call', async () => {
  const platform = page({ answer: 'ok', marks: [{ found: true }] });
  const { use } = await connect(platform);
  const marks = [{ shape: 'outline', anchor: { testid: 'step-1' }, text: 'It failed here' }];
  const { answer } = await use('superseo_gui_show', { ...target, marks });
  expect(answer.data).toEqual({ shown: true, answer: 'ok', text: 'Shown.', marks: [{ found: true }] });
  expect(answer.show).toEqual({ result: target, link });
  expect(platform.calls.map((call) => [call.operation, call.input.kind])).toEqual([
    ['gui.link_set', undefined],
    ['gui.intent_send', 'show'],
    ['gui.intent_send', 'mark'],
  ]);
});

test.each([
  ['held', { answer: 'held', why: 'the person has unsaved edits' }, 'the person has unsaved edits'],
  ['stopped', { answer: 'stopped' }, 'Do not try again'],
  ['no_view', { answer: 'no_view' }, 'no tab'],
  ['timeout', { answer: 'timeout' }, 'did not answer'],
  ['unsupported', { answer: 'unsupported' }, 'older build'],
])('"not shown" is no error of the work: %s', async (word, answered, says) => {
  const { use } = await connect(page(answered));
  const { isError, answer } = await use('superseo_gui_show', target);
  expect(isError).toBe(false);
  expect(answer.data).toMatchObject({ shown: false, answer: word });
  expect(answer.data.text).toMatch(/^Not shown: /);
  expect(answer.data.text).toContain(says);
  expect(answer.data.text).toContain(`Carry on. Link: ${link}`);
});

test('a refusal of the link says "not shown" as well', async () => {
  const platform = page({ answer: 'ok' });
  platform.answers({
    'gui.link_set': () => {
      throw refuse.state('closed', 'No page of the app is open.');
    },
  });
  const { use } = await connect(platform);
  const { isError, answer } = await use('superseo_gui_show', target);
  expect([isError, answer.data.answer]).toEqual([false, 'no_view']);
  expect(answer.data.text).toContain(link);
});

test('a refusal keeps its own reason, and a fault stops no work either', async () => {
  const limit = refuse.limit('Over the limit of 60 calls a minute.', new Date('2027-01-12T09:01:00.000Z'));
  const platform = createPlatform({ takeCall: () => Promise.reject(limit) });
  const { use } = await connect(platform);
  for (const [tool, input, address] of [
    ['superseo_gui_show', target, link],
    ['superseo_gui_mark', { clear: true }, 'https://app.superseo.example/'],
    ['superseo_gui_state', { look: true }, 'https://app.superseo.example/'],
  ] as const) {
    const { isError, answer } = await use(tool, input);
    expect(isError, tool).toBe(false);
    expect(answer.data, tool).toEqual({
      shown: false,
      reason: 'limit',
      text: `Not shown: Over the limit of 60 calls a minute. Carry on. Link: ${address}`,
    });
  }
  expect(platform.logged.map(({ outcome }) => outcome)).toEqual(['refused', 'refused', 'refused']);
  // Without a look it reads, and a read that was refused has nothing to say.
  expect((await use('superseo_gui_state')).isError).toBe(true);

  const broken = page(() => {
    throw new Error('connection to 10.0.0.7 refused');
  });
  const failed = await (await connect(broken)).use('superseo_gui_show', target);
  expect(failed.isError).toBe(false);
  expect(failed.answer.data).toMatchObject({ shown: false, reason: 'failed' });
  expect(failed.answer.data.text).toContain(link);
  expect(JSON.stringify(failed.answer)).not.toContain('10.0.0.7');
  expect(broken.faults).toHaveLength(1);
});

test('marks that fail leave the screen shown', async () => {
  const platform = createPlatform();
  platform.answers({
    'gui.link_set': {},
    'gui.intent_send': ({ input }) => {
      if (input.kind === 'mark') throw new Error('gone');
      return { answer: 'ok' };
    },
  });
  const { use } = await connect(platform);
  const marks = [{ shape: 'outline', anchor: { testid: 'step-1' } }];
  const { isError, answer } = await use('superseo_gui_show', { ...target, marks });
  expect([isError, answer.data.shown, answer.data.reason]).toEqual([false, true, 'failed']);
});

test('a mark that is not shown links to the screen that the page showed last', async () => {
  const platform = page({ answer: 'held' });
  platform.answers({ 'gui.link_set': { view: target } });
  const { use } = await connect(platform);
  for (const [tool, input] of [
    ['superseo_gui_mark', { clear: true }],
    ['superseo_gui_state', { look: true }],
  ] as const) {
    const { answer } = await use(tool, input);
    expect(answer.data.text, tool).toContain(`Link: ${link}`);
    expect(answer.show, tool).toEqual({ result: target, link });
  }
});

test('a screen that is not there is not shown, and a wrong parameter is refused, before the page is asked', async () => {
  const platform = page({ answer: 'ok' });
  const { use } = await connect(platform);
  const wrong = await use('superseo_gui_show', { screen: 'RunDetails' });
  expect(wrong.isError).toBe(false);
  expect(wrong.answer.data).toMatchObject({ shown: false, answer: 'not_found' });
  expect(wrong.answer.data.text).toMatch(/closest names are RunDetail, .*Link: https:/);
  expect((await use('superseo_gui_show', { screen: 'RunDetail' })).answer.refusal.next.text).toContain('run');
  const extra = await use('superseo_gui_show', { ...target, params: { run, colour: 'red' } });
  expect(extra.answer.refusal.field).toBe('params');
  expect(platform.calls).toEqual([]);
});

test('the limits of a mark hold', async () => {
  const platform = page({ answer: 'ok' });
  const { use } = await connect(platform);
  const mark = (more: object) => ({ shape: 'outline', anchor: { text: 'Save' }, ...more });
  const refused = async (marks: object[]) => (await use('superseo_gui_mark', { marks })).answer.status;
  expect(await refused(Array.from({ length: 13 }, () => mark({})))).toBe('refused');
  expect(await refused([mark({ text: 'x'.repeat(201) })])).toBe('refused');
  expect(await refused([mark({ anchor: { x: 1.2, y: 0 } })])).toBe('refused');
  const points = Array.from({ length: 301 }, () => ({ x: 0.5, y: 0.5 }));
  expect(await refused([{ shape: 'stroke', points }])).toBe('refused');
  expect(platform.calls).toEqual([]);
  expect(await refused([{ shape: 'stroke', points: points.slice(1) }, mark({})])).toBe('ok');
});

test('marks are cleared, alone or before new ones', async () => {
  const platform = page({ answer: 'ok' });
  const { use } = await connect(platform);
  await use('superseo_gui_mark', { clear: true });
  await use('superseo_gui_mark', {
    clear: true,
    marks: [{ shape: 'step', number: 1, anchor: { text: 'Save' } }],
  });
  const kinds = platform.calls.map((call) => call.input.kind).filter((kind) => kind !== undefined);
  expect(kinds).toEqual(['clear', 'clear', 'mark']);
  expect((await use('superseo_gui_mark')).answer.refusal.field).toBe('marks');
});

test('what the person sees comes from the last report, or from a look', async () => {
  const platform = page({ answer: 'ok', screen: 'Main', content: 'Today' });
  platform.answers({ 'gui.view_state_get': { screen: 'Runs' } });
  const { use } = await connect(platform);
  expect((await use('superseo_gui_state')).answer.data).toEqual({ screen: 'Runs' });
  expect(platform.names()).toEqual(['gui.view_state_get']);
  expect((await use('superseo_gui_state', { look: true })).answer.data).toMatchObject({ content: 'Today' });
});

test('the screens, the open pages and the level', async () => {
  const platform = createPlatform();
  platform.answers({
    'gui.manifest': { hash: 'h', screens: [] },
    'gui.view_list': { items: [] },
    'gui.prefs_get': { showing_level: 'steps' },
  });
  const { use } = await connect(platform);
  const all = await use('superseo_gui');
  expect(all.answer.data.hash).toBe('h');
  expect(all.answer.data.screens.length).toBeGreaterThan(40);
  const one = await use('superseo_gui', { screen: 'RunDetail' });
  expect(one.answer.data.screens).toHaveLength(1);
  expect(one.answer.data.screens[0].marks).toBeDefined();
});

test('a link to a screen moves nothing', async () => {
  const platform = createPlatform();
  platform.answers({ 'gui.manifest': { hash: 'h' } });
  const { use } = await connect(platform);
  expect((await use('superseo_open_gui', target)).answer.data.link).toBe(link);
  expect(platform.names()).toEqual(['gui.manifest']);
});

/** A value that each kind of parameter takes. */
const sampleOf = (param: { type: string; values?: readonly string[] }): string =>
  param.values?.[0] ?? (param.type === 'id' ? run : 'a');

test.each(['main', 'admin'] as const)('every screen of the list can be asked for: %s', async (server) => {
  const platform = createPlatform({ server, level: server === 'main' ? 'operate' : 'administer' });
  platform.answers({
    'gui.link_set': {},
    'gui.intent_send': { answer: 'ok' },
    'gui.manifest': { hash: 'h' },
  });
  const { use } = await connect(platform);
  const prefix = server === 'main' ? 'superseo_' : 'superseoadmin_';
  const { screens } = server === 'main' ? mainScreenManifest : adminScreenManifest;
  const wrong: string[] = [];
  for (const { name, can_be_shown, params } of screens) {
    const needed = Object.fromEntries(
      params
        .filter((param) => param.in === 'path' || ('required' in param && param.required === true))
        .map((param) => [param.name, sampleOf(param)]),
    );
    const shown = await use(`${prefix}gui_show`, { screen: name, params: needed });
    if (shown.answer.data?.shown !== can_be_shown || shown.answer.show.link === undefined) wrong.push(name);
    const link = await use(`${prefix}open_gui`, { screen: name, params: needed });
    if (link.answer.data?.link === undefined) wrong.push(name);
  }
  expect(wrong).toEqual([]);
});
