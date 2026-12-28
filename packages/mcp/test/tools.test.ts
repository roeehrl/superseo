import { events } from '@superseo/api-contract/manifest/events';
import { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  annotationsOf,
  defineTool,
  instructionsFor,
  instructionsOf,
  namedOperations,
  nearestOperations,
  prefixes,
  problemsOf,
  toolsFor,
  toolsOf,
  watchedEvents,
} from '../src/index.ts';
import { connect, createPlatform } from './host.ts';

const names = (tools: readonly { name: string }[]) => tools.map((tool) => tool.name);

test('the tools of the main server by the level of the login', () => {
  expect(names(toolsFor('main', { level: 'read_only' }))).toMatchInlineSnapshot(`
    [
      "overview",
      "queue",
      "guide",
      "trace",
      "operations",
      "read",
      "wait",
      "watch",
      "file",
      "gui",
      "gui_state",
      "open_gui",
    ]
  `);
  const changing = names(toolsFor('main', { level: 'operate' })).filter(
    (name) => !names(toolsFor('main', { level: 'read_only' })).includes(name),
  );
  expect(changing).toMatchInlineSnapshot(`
    [
      "product_register",
      "draft_save",
      "release_request",
      "placement_record",
      "ask",
      "write",
      "act",
      "gui_show",
      "gui_mark",
    ]
  `);
  expect(toolsFor('main', { level: 'administer' })).toEqual(toolsFor('main', { level: 'operate' }));
});

test('the tools of the admin server by the level of the login', () => {
  expect(names(toolsFor('admin', { level: 'read_only' }))).toMatchInlineSnapshot(`
    [
      "overview",
      "operations",
      "read",
      "wait",
      "watch",
      "file",
      "gui",
      "gui_state",
      "open_gui",
    ]
  `);
  expect(names(toolsFor('admin', { level: 'administer' }))).toMatchInlineSnapshot(`
    [
      "overview",
      "operations",
      "read",
      "write",
      "act",
      "wait",
      "watch",
      "file",
      "gui",
      "gui_show",
      "gui_state",
      "gui_mark",
      "open_gui",
    ]
  `);
});

test('each tool names operations that exist and that an agent may call', () => {
  expect(problemsOf('main', toolsOf.main)).toEqual([]);
  expect(problemsOf('admin', toolsOf.admin)).toEqual([]);
  const wrong = (operations: string[]) =>
    defineTool({
      name: 'wrong',
      title: 'Wrong',
      description: 'Wrong',
      effect: 'read',
      outward: false,
      operations,
      input: z.strictObject({}),
      run: () => Promise.reject(new Error('It never runs')),
    });
  expect(
    problemsOf('main', [wrong(['queue.gone']), wrong(['approval.give']), wrong(['org.delete'])]),
  ).toEqual([
    'wrong uses queue.gone, which is not in the registry',
    'wrong is there twice',
    'wrong uses approval.give, which no agent may call',
    'wrong is there twice',
    'wrong uses org.delete, and is not marked destructive',
  ]);
});

/** The table of chapter 20 section 7: each tool of the main server with the lines that it uses. */
const designed: Readonly<Record<string, readonly string[]>> = {
  operations: ['mcp.operation_list', 'mcp.operation_get'],
  overview: [
    ...['mcp.whoami', 'org.get', 'product.list', 'run.list', 'queue.runway_get', 'approval.list'],
    ...['decision.list', 'browser.handoff_list', 'standing.list', 'queue.get'],
  ],
  queue: ['queue.get', 'task.get', 'draft.get', 'venue.get'],
  product_register: ['product.register', 'source.add'],
  guide: ['venue.get', 'fact.list', 'fact.never_say_list', 'knowledge.search', 'mcp.operation_get'],
  draft_save: ['draft.check', 'draft.save'],
  release_request: [
    ...['approval.request', 'outreach.sequence_preview', 'outreach.sequence_start'],
    ...['outreach.note_send', 'thread.reply_send'],
  ],
  placement_record: ['placement.record', 'link.get'],
  ask: ['chat.thread_open', 'chat.send', 'event.list', 'run.get', 'chat.thread_get'],
  trace: ['run.get', 'run.step_get'],
  wait: ['event.list', 'run.get', 'approval.get', 'standing.get'],
  watch: ['event.cursor_get', 'event.list'],
  file: ['file.get', 'asset.get', 'browser.frame_get', 'browser.recording_get'],
  gui: ['gui.manifest', 'gui.view_list', 'gui.prefs_get'],
  gui_show: ['gui.link_set', 'gui.intent_send'],
  gui_state: ['gui.view_state_get', 'gui.intent_send'],
  gui_mark: ['gui.intent_send'],
  open_gui: ['gui.manifest'],
};
/**
 * What a tool uses beyond its row. A wait follows jobs and hand-offs alike (01 section 8), and an intent needs
 * a link to a tab (18b section 4.6).
 */
const beyond: Readonly<Record<string, readonly string[]>> = {
  wait: ['browser.session_get', 'file.get'],
  file: ['metric.export', 'placement.export', 'sample.source_export'],
  gui_state: ['gui.link_set'],
  gui_mark: ['gui.link_set'],
};

test('each tool says that it uses the lines of its row in the design', () => {
  const said = Object.fromEntries(
    toolsOf.main.flatMap((tool) => {
      const used = namedOperations(tool);
      return used === null ? [] : [[tool.name, [...used].sort()]];
    }),
  );
  const expected = Object.fromEntries(
    Object.entries(designed).map(([name, used]) => [name, [...used, ...(beyond[name] ?? [])].sort()]),
  );
  expect(said).toEqual(expected);
});

/** A look needs a link to a tab and an intent. Neither changes a record or moves the page. */
const lookingOnly = ['gui.link_set', 'gui.intent_send'];

test('a mark on a tool is true for every operation it uses', () => {
  for (const [server, registry] of [
    ['main', mainOperations],
    ['admin', adminOperations],
  ] as const) {
    for (const tool of toolsOf[server]) {
      const marks = annotationsOf(tool);
      expect(marks.readOnlyHint && marks.destructiveHint).toBe(false);
      const used = namedOperations(tool);
      if (used === null) continue;
      const effects = registry
        .filter(
          (entry) =>
            used.includes(entry.name) && !(tool.effect === 'read' && lookingOnly.includes(entry.name)),
        )
        .map((entry) => entry.effect);
      if (tool.effect === 'read') expect(effects.every((effect) => effect === 'READ')).toBe(true);
      if (tool.effect === 'write') expect(effects).not.toContain('DANGER');
    }
  }
});

test('no text of the main server speaks of the admin server or of an operation that only it has', async () => {
  const { client } = await connect(createPlatform({ level: 'administer' }));
  const { tools } = await client.listTools();
  const text = `${instructionsOf.main}\n${JSON.stringify(tools)}`;
  expect(text).not.toContain('superseoadmin');
  expect(text).not.toMatch(/admin (app|server)/i);
  const shared = new Set<string>(mainOperations.map((entry) => entry.name));
  const adminOnly = adminOperations.map((entry) => entry.name).filter((name) => !shared.has(name));
  expect(adminOnly.filter((name) => text.includes(name))).toEqual([]);
});

test('no text of the admin server offers "View as"', async () => {
  const { client } = await connect(createPlatform({ server: 'admin', level: 'administer' }));
  const { tools } = await client.listTools();
  expect(`${instructionsOf.admin}\n${JSON.stringify(tools)}`).not.toMatch(/view[ _]as/i);
});

test('no tool of the main server takes an organization, and the call tools of the admin server do', async () => {
  const main = await connect(createPlatform({ level: 'administer' }));
  const withOrg = (tools: { name: string; inputSchema: { properties?: object } }[]) =>
    tools.filter((tool) => 'org_id' in (tool.inputSchema.properties ?? {})).map((tool) => tool.name);
  expect(withOrg((await main.client.listTools()).tools)).toEqual([]);
  const admin = await connect(createPlatform({ server: 'admin', level: 'administer' }));
  expect(withOrg((await admin.client.listTools()).tools)).toEqual([
    'superseoadmin_read',
    'superseoadmin_write',
    'superseoadmin_act',
    'superseoadmin_wait',
    'superseoadmin_watch',
  ]);
});

test('the instructions name only tools that are there', () => {
  for (const server of ['main', 'admin'] as const) {
    const named = instructionsOf[server].match(/superseo(?:admin)?_[a-z_]+/g) ?? [];
    const there = toolsOf[server].map((tool) => `${prefixes[server]}${tool.name}`);
    expect([...new Set(named)].filter((name) => !there.includes(name))).toEqual([]);
  }
});

test('the set for a public directory leaves out what can act in a signed-in site', () => {
  const all = names(toolsFor('main', { level: 'administer' }));
  const listed = names(toolsFor('main', { level: 'administer', directory: true }));
  expect(all.filter((name) => !listed.includes(name))).toEqual(['act']);
});

const version = '0b8f8a52-6f0c-4b8e-9a55-1f2c3d4e5f60';

test('the set for a public directory names nothing that it leaves out', async () => {
  const { client } = await connect(createPlatform({ level: 'administer' }), 'new', true);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() ?? '';
  expect(instructions).toBe(instructionsFor('main', { directory: true }));
  const named = `${instructions}\n${JSON.stringify(tools)}`.match(/superseo_[a-z_]+/g) ?? [];
  const there = tools.map((tool) => tool.name);
  expect([...new Set(named)].filter((name) => !there.includes(name))).toEqual([]);
  const release = tools.find((tool) => tool.name === 'superseo_release_request');
  expect(release?.inputSchema.properties?.route).toMatchObject({ enum: ['api', 'pull_request'] });
});

test('the set for a public directory asks for no release through the browser', async () => {
  const platform = createPlatform();
  platform.answers({ 'approval.request': { status: 'refused', refusal: { reason: 'not_found' } } });
  const { use } = await connect(platform, 'new', true);
  const draft = { what: 'draft', draft_version_id: version };
  for (const input of [draft, { ...draft, route: 'browser' }]) {
    const { answer } = await use('superseo_release_request', input);
    expect(answer.refusal).toMatchObject({ reason: 'invalid', field: 'route' });
  }
  expect(platform.calls).toEqual([]);
  const api = await use('superseo_release_request', { ...draft, route: 'api' });
  expect(api.answer.status).toBe('refused');
  expect(platform.calls[0]?.input).toMatchObject({ route: 'api' });
});

test('the set for a public directory says who does what it cannot', async () => {
  const platform = createPlatform({ level: 'administer' });
  const { use } = await connect(platform, 'new', true);
  const typed = await use('superseo_write', { operation: 'browser.act' });
  expect(typed.answer.refusal).toMatchObject({
    reason: 'never',
    next: { screen: 'BrowserSession', link: expect.stringContaining('https://app.superseo.example/') },
  });
  expect(JSON.stringify(typed.answer)).not.toContain('superseo_act');
  const asked = await use('superseo_write', { operation: 'approval.request' });
  expect(asked.answer.refusal.next.text).toContain('superseo_release_request');
  const hidden = await use('superseo_act', { operation: 'run.stop' });
  expect(hidden.answer.refusal.reason).toBe('never');
  expect(platform.calls).toEqual([]);
});

test('a watch asks for events that exist', () => {
  const known = events.map((event) => event.key as string);
  expect(watchedEvents.filter((name) => !known.includes(name))).toEqual([]);
});

test('the closest names of a wrong one', () => {
  expect(nearestOperations('main', 'product.lst')[0]).toBe('product.list');
  expect(nearestOperations('main', 'runs.list')[0]).toBe('run.list');
  expect(nearestOperations('admin', 'customers.list')[0]).toBe('customer.list');
});

test.each(['main', 'admin'] as const)('the committed tool list, as an agent reads it: %s', async (server) => {
  const { client } = await connect(createPlatform({ server, level: 'administer' }));
  expect((await client.listTools()).tools).toMatchSnapshot();
});
