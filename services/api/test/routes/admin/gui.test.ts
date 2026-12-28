import { staff, type TestApp } from '@superseo/api/testing';
import { adminScreenManifest } from '@superseo/api-contract/screens';
import { buildGuiPrefs } from '@superseo/testing/builders/tenancy';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { intentLasts, type ViewOwner } from '../../../src/hub/views.ts';
import { conforms } from '../../conforms.ts';
import {
  type Answers,
  createShownApp,
  onItsWay,
  openTab,
  startAnew,
  until,
  viewsOf,
} from '../main/gui/tabs.ts';

const own = (identityId: string): ViewOwner => ({ server: 'admin', orgId: null, identityId });
const owner = own(staff.owner.identityId);
const support = own(staff.support.identityId);

let app: TestApp;
beforeAll(async () => {
  app = await createShownApp();
});
afterAll(() => app.close());
beforeEach(() => startAnew(app));
/** Lets an intent that no page answered run out, so that its request ends. */
afterEach(async () => {
  await app.clock.advance(intentLasts + 1);
});

const agent = () => app.staffAgent.administer;
const views = () => viewsOf(app, 'admin');
const eventsOf = async (name: string) => (await app.events(null)).filter((event) => event.name === name);
async function linked(answers?: Answers) {
  const tab = await openTab(app, owner, {}, answers);
  await agent().ok('gui.link_set', {});
  return tab;
}

test('gui.manifest is the list of the admin app', async () => {
  const list = await app.staff.support.ok('gui.manifest', {});
  expect(list).toEqual(JSON.parse(JSON.stringify(adminScreenManifest)));
});

describe('the tabs of the admin app', () => {
  test('are apart from those of the main app', async () => {
    const tab = await openTab(app, owner, { params: { queue: 'mail' } });
    expect((await agent().ok('gui.view_list', {})).views).toMatchObject([
      { id: tab.id, screen: 'AdminOperations', params: { queue: 'mail' }, link: null },
    ]);
    expect((await app.staff.support.ok('gui.view_list', {})).views).toEqual([]);
    expect(await viewsOf(app, 'main').list({ ...owner, server: 'main' })).toEqual([]);
  });

  test('are linked to by an agent that administers, and the event is one of the platform', async () => {
    expect(await agent().refused('gui.link_set', {})).toMatchObject({ reason: 'state' });
    const tab = await linked();
    expect((await eventsOf('gui.link_set')).at(-1)).toMatchObject({ org_id: null, record_id: tab.id });
    expect((await views().get(owner, tab.id))?.link).not.toBeNull();
    expect(await app.staff.support.refused('gui.link_remove', { view_id: tab.id })).toMatchObject({
      reason: 'not_found',
    });
    expect(await agent().ok('gui.link_remove', {})).toEqual({ ended_view_ids: [tab.id] });
  });
});

describe('gui.intent_send', () => {
  test('shows an admin screen, and knows none of the main app', async () => {
    const tab = await linked();
    const params = { state: 'failed' };
    const show = { kind: 'show', screen: 'AdminOperations', params } as const;
    expect(await agent().ok('gui.intent_send', show)).toMatchObject({ answer: 'ok', view: { id: tab.id } });
    expect(tab.asked[0]?.body).toEqual({ screen: 'AdminOperations', params });
    expect(await agent().ok('gui.intent_send', { kind: 'show', screen: 'Leads' })).toMatchObject({
      answer: 'not_found',
    });
    expect((await app.audit('gui.intent_send')).at(-1)?.details).toMatchObject({ answer: 'not_found' });
  });

  test('a screen above the role of the person is forbidden', async () => {
    const above = adminScreenManifest.screens.find(
      (screen) =>
        (screen.role as string) !== 'support' && !screen.params.some((param) => 'required' in param),
    );
    if (above === undefined) return;
    await openTab(app, support);
    await app.staff.support.ok('gui.link_set', {});
    expect(await app.staff.support.ok('gui.intent_send', { kind: 'show', screen: above.name })).toMatchObject(
      { answer: 'forbidden', why: expect.stringContaining(above.role) },
    );
  });
});

describe('what an agent reads of an admin page', () => {
  const controls = [{ kind: 'button', label: 'Retry', testid: 'job-1', place: null }] as const;

  test('is its controls', async () => {
    await linked(() => ({ answer: 'ok', result: { content: { controls } } }));
    expect((await agent().ok('gui.intent_send', { kind: 'look' })).content).toEqual({ controls });
    expect(await agent().ok('gui.view_state_get', {})).toMatchObject({
      view: { screen: 'AdminOperations' },
      content: { controls },
      content_missing: null,
    });
  });

  test('is read by a Read only login too, and each look has its audit row', async () => {
    const tab = await openTab(app, owner, {}, () => ({ answer: 'ok', result: { content: { controls } } }));
    const before = (await app.audit('gui.view_state_get')).length;
    expect(await app.staffAgent.read_only.ok('gui.view_state_get', {})).toMatchObject({
      view: { id: tab.id, link: null },
      content: { controls },
    });
    const rows = await app.audit('gui.view_state_get');
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      org_id: null,
      record_id: tab.id,
      details: { kind: 'look', answer: 'ok', intent_id: tab.asked[0]?.id },
    });
  });

  test('takes no free text as the name of a screen', async () => {
    const state = { screen: 'dana@codonic.example', params: {}, focused: true, dirty: false };
    await linked(() => ({ answer: 'ok', result: { state } }));
    const sent = await agent().ok('gui.intent_send', { kind: 'clear' });
    expect(sent).toMatchObject({ answer: 'unsupported', view: { screen: 'AdminOperations' } });
    expect(JSON.stringify(await app.audit('gui.intent_send'))).not.toContain('codonic.example');
  });

  test('is never its content, whatever the page sends', async () => {
    const texts = [{ testid: null, text: 'dana@codonic.example' }];
    await linked(() => ({ answer: 'ok', result: { content: { controls, texts } } }));
    const read = [
      await agent().ok('gui.intent_send', { kind: 'look' }),
      await agent().ok('gui.view_state_get', {}),
    ];
    expect(read).toMatchObject([
      { answer: 'unsupported', content: null },
      { content: null, content_missing: expect.any(String) },
    ]);
    expect(JSON.stringify(read)).not.toContain('codonic.example');
  });
});

test('gui.prefs_get gives the showing level of the admin app alone', async () => {
  expect(await agent().ok('gui.prefs_get', {})).toEqual({ showing_level: 'checkpoints' });
  const { identityId: identity_id } = staff.owner;
  await buildGuiPrefs(app.build, { identity_id, app: 'admin', showing_level: 'result' });
  expect(await app.staff.owner.ok('gui.prefs_get', {})).toEqual({ showing_level: 'result' });
  expect(await app.staff.admin.ok('gui.prefs_get', {})).toEqual({ showing_level: 'checkpoints' });
});

test('gui.prefs_set sets the showing level of the admin app alone', async () => {
  expect(await app.staff.admin.ok('gui.prefs_set', { showing_level: 'steps' })).toEqual({
    showing_level: 'steps',
  });
  expect(await app.staff.admin.ok('gui.prefs_get', {})).toEqual({ showing_level: 'steps' });
  const event = (await eventsOf('gui.prefs_set')).at(-1);
  expect(event).toMatchObject({ org_id: null, record_kind: 'gui_pref' });
  expect(await app.find('gui_prefs', event?.record_id ?? '')).toMatchObject({
    identity_id: staff.admin.identityId,
    app: 'admin',
    mode: null,
  });
  const before = (await eventsOf('gui.prefs_set')).length;
  await app.staff.admin.ok('gui.prefs_set', { showing_level: 'steps' });
  expect(await eventsOf('gui.prefs_set')).toHaveLength(before);
  // It wears the night theme always and has no mode, so neither is a setting here.
  expect(await app.staff.admin.refused('gui.prefs_set', { theme: 'day' } as never)).toMatchObject({
    reason: 'invalid',
  });
});

const atWork = { screen: 'AdminOperations', params: {}, focused: true, dirty: false };

describe("the page's half", () => {
  test('a tab registers, reports, answers, stops and goes on', async () => {
    const person = app.staff.owner;
    const { view } = await person.ok('gui.view_register', atWork);
    expect((await agent().ok('gui.view_list', {})).views).toEqual([view]);
    expect(await person.refused('gui.view_register', { ...atWork, screen: 'Leads' })).toMatchObject({
      field: 'screen',
    });
    const view_id = view.id;
    const moved = { ...atWork, params: { state: 'failed' }, dirty: true };
    expect((await person.ok('gui.view_state_put', { view_id, ...moved })).view).toMatchObject(moved);
    expect(await app.staff.admin.refused('gui.view_state_put', { view_id, ...moved })).toMatchObject({
      reason: 'not_found',
    });
    await agent().ok('gui.link_set', {});
    expect((await person.ok('gui.showing_stop', { view_id })).view.stopped).toBe(true);
    expect((await agent().ok('gui.intent_send', { kind: 'clear' })).answer).toBe('stopped');
    expect((await person.ok('gui.showing_resume', { view_id })).view.stopped).toBe(false);
  });

  test('answers a look with controls, and content is refused before anybody reads it', async () => {
    const tab = await linked(() => null);
    const sent = onItsWay(agent().ok('gui.intent_send', { kind: 'look' }));
    await until(() => tab.asked.length === 1);
    const post = { view_id: tab.id, intent_id: tab.asked[0]?.id ?? '', answer: 'ok' } as const;
    const texts = [{ testid: null, text: 'dana@codonic.example' }];
    expect(
      await app.staff.owner.refused('gui.view_result_post', {
        ...post,
        result: { content: { controls: [], texts } },
      } as never),
    ).toMatchObject({ reason: 'invalid' });
    const content = { controls: [] };
    expect(await app.staff.owner.ok('gui.view_result_post', { ...post, result: { content } })).toEqual({
      taken: true,
    });
    expect(await sent).toMatchObject({ answer: 'ok', content });
  });
});

/** A tab in front for the support person and one for the owner, whose agents call too. None is linked. */
async function tabs(): Promise<string> {
  for (const person of [support, owner]) {
    for (const { id } of await views().list(person)) await views().unlink(person, { viewId: id });
    await app.clock.advance(3000);
    await openTab(app, person);
  }
  return (await views().list(support))[0]?.id ?? '';
}
async function linkedTabs(): Promise<string> {
  const id = await tabs();
  for (const caller of [app.staff.support, agent()]) await caller.ok('gui.link_set', {});
  return id;
}

/** Each call asks for the other level, so that each changes something. */
let turn = 0;

conforms(
  'admin',
  'gui',
  () => app,
  {
    'gui.manifest': () => ({}),
    'gui.view_list': async () => {
      await tabs();
      return {};
    },
    'gui.view_state_get': async () => {
      await tabs();
      return {};
    },
    'gui.intent_send': async () => {
      await linkedTabs();
      return { kind: 'show', screen: 'AdminOperations' };
    },
    'gui.link_set': async () => {
      await tabs();
      return {};
    },
    'gui.link_remove': async () => ({ view_id: await linkedTabs() }),
    'gui.prefs_get': () => ({}),
    'gui.prefs_set': () => {
      turn += 1;
      return { showing_level: turn % 2 === 0 ? 'steps' : 'off' };
    },
    'gui.view_register': () => atWork,
    'gui.view_state_put': async () => ({ view_id: await tabs(), ...atWork, dirty: true }),
    'gui.view_result_post': async () => {
      // The tab opened last is the one in front. The intent of the call before runs out.
      await app.clock.advance(intentLasts + 1);
      const tab = await openTab(app, support, {}, () => null);
      await app.staff.support.ok('gui.link_set', {});
      // A look leaves no event when it ends, whenever that is.
      onItsWay(app.staff.support.call('gui.intent_send', { kind: 'look' }));
      await until(() => tab.asked.length === 1);
      return { view_id: tab.id, intent_id: tab.asked[0]?.id ?? '', answer: 'ok' };
    },
    'gui.showing_stop': async () => ({ view_id: await tabs() }),
    'gui.showing_resume': async () => {
      const view_id = await tabs();
      await views().stop(support, view_id, true);
      return { view_id };
    },
  },
  { agentInput: { 'gui.link_remove': async () => (await linkedTabs()) && {} } },
);
