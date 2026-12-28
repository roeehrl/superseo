/**
 * The checks 3, 6 and 7 of the parity test, chapter 26 section 3: the ones on the tools. The others are in
 * test/parity. Check 6 is held here for what an agent may be told; that each screen really opens is checked
 * in the built app.
 */
import { codonic, people, staff } from '@superseo/api/testing';
import type { Server } from '@superseo/api-contract/ops';
import { otherRoutes } from '@superseo/api-contract/ops';
import { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import { mainScreenManifest } from '@superseo/api-contract/screens';
import { agentShows, operationSentence, screenSentence } from '@superseo/i18n/sentences';
import { everyWordOf } from '@superseo/i18n/testing';
import { linkTo, namedOperations, prefixes, toolsOf } from '@superseo/mcp';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createMcpTest, type McpTest } from './app.ts';

let mcp: McpTest;
beforeAll(async () => {
  mcp = await createMcpTest();
});
afterAll(() => mcp.close());

const servers = ['main', 'admin'] as const;
const registries = { main: mainOperations, admin: adminOperations };
const whole = (server: Server) =>
  server === 'main'
    ? mcp.agent('administer', people.dana.identityId, 'main')
    : mcp.agent('administer', staff.owner.identityId, 'admin');

describe.each(servers)('3: the %s server', (server) => {
  test('every operation that a tool names has a route on this server', () => {
    const { routes } = mcp.app[server].api.routes;
    const served = new Set<string>(routes.map(({ entry }) => entry.name));
    for (const tool of toolsOf[server]) {
      expect(
        (namedOperations(tool) ?? []).filter((name) => !served.has(name)),
        tool.name,
      ).toEqual([]);
    }
  });

  test('every operation is reached by the tool of its effect, and by no other', async () => {
    const { use } = whole(server);
    const tools = { READ: 'read', WRITE: 'write', DANGER: 'act' } as const;
    for (const { name, effect, agents } of registries[server]) {
      if (agents === 'never') continue;
      const wrong = effect === 'WRITE' ? 'act' : 'write';
      const { answer } = await use(wrong, { operation: name });
      expect(answer, name).toMatchObject({
        status: 'refused',
        refusal: { reason: 'invalid', field: 'operation', next: { operation: name } },
      });
      expect(answer.refusal.next.text, name).toContain(`${prefixes[server]}${tools[effect]}`);
    }
  }, 60_000);

  test('what the routes beside the operations name as their tool is there', () => {
    const named = otherRoutes
      .filter((route) => (route.servers as readonly Server[]).includes(server))
      .flatMap((route) => route.covered_by.match(/superseo_[a-z_]+/g) ?? [])
      .map((name) => name.slice(prefixes.main.length));
    const there = toolsOf[server].map((tool) => tool.name);
    expect(named.filter((name) => !there.includes(name))).toEqual([]);
  });
});

describe('7: the two servers', () => {
  const listed = async (server: Server) =>
    new Map(
      (await whole(server).client.listTools()).map((tool) => [
        tool.name.slice(prefixes[server].length),
        tool,
      ]),
    );

  test('name their tools alike, each under its own prefix', async () => {
    for (const server of servers) {
      for (const { name } of await whole(server).client.listTools()) {
        expect(name).toMatch(server === 'main' ? /^superseo_[a-z_]+$/ : /^superseoadmin_[a-z_]+$/);
      }
    }
    const [main, admin] = [await listed('main'), await listed('admin')];
    expect([...admin.keys()].filter((name) => !main.has(name))).toEqual([]);
    for (const [name, tool] of admin) {
      const marks = (held: typeof tool | undefined) => ({ ...(held?.annotations as object), title: null });
      expect(marks(tool), name).toEqual(marks(main.get(name)));
    }
  });

  test('answer and refuse in one shape', async () => {
    const shape = (value: unknown): unknown =>
      typeof value === 'object' && value !== null
        ? Object.fromEntries(Object.entries(value).map(([key, held]) => [key, shape(held)]))
        : typeof value;
    const both = async (tool: string, input: Record<string, unknown>) => {
      const main = await whole('main').use(tool, input);
      const admin = await whole('admin').use(tool, input);
      expect([admin.isError, shape(admin.answer)]).toEqual([main.isError, shape(main.answer)]);
      expect(admin.raw.content.map(({ type }) => type)).toEqual(main.raw.content.map(({ type }) => type));
    };
    await both('read', { operation: 'no.such' });
    await both('read', { operation: 'approval.get', surplus: true });
    await both('watch', { cursor: 1_000_000 });
    await both('act', { operation: 'approval.list' });
    await both('wait', { kind: 'nothing', id: 'x' });
  });

  test('succeed and ask for confirmation in one shape, and admin never returns released', async () => {
    const keysOf = (value: Record<string, unknown>) => Object.keys(value).sort();

    // `ok` envelope across main and admin (both operations have showable screens)
    const mainOk = await whole('main').use('read', { operation: 'approval.list', input: {} });
    const adminOk = await whole('admin').use('read', { operation: 'approval.list', input: {} });
    expect([mainOk.isError, mainOk.answer.status]).toEqual([false, 'ok']);
    expect([adminOk.isError, adminOk.answer.status]).toEqual([false, 'ok']);
    expect(keysOf(adminOk.answer)).toEqual(keysOf(mainOk.answer));
    expect('released_under' in mainOk.answer).toBe(false);
    expect('released_under' in adminOk.answer).toBe(false);

    // `needs_confirm` envelope across main and admin
    const mainConfirm = await whole('main').use('act', {
      operation: 'org.agents_pause',
      input: { reason: 'Envelope parity check' },
    });
    const adminConfirm = await whole('admin').use('act', {
      operation: 'switch.set',
      input: { key: 'read_only', is_on: true, reason: 'Envelope parity check' },
    });
    expect([mainConfirm.isError, mainConfirm.answer.status]).toEqual([false, 'needs_confirm']);
    expect([adminConfirm.isError, adminConfirm.answer.status]).toEqual([false, 'needs_confirm']);
    expect(keysOf(adminConfirm.answer)).toEqual(keysOf(mainConfirm.answer));
    expect(keysOf(adminConfirm.answer.would)).toEqual(keysOf(mainConfirm.answer.would));
    expect('released_under' in adminConfirm.answer).toBe(false);

    // `admin` has no standing release: its `person` line answers `pending_approval`, never `released`.
    const adminPerson = await whole('admin').use('act', {
      operation: 'customer.delete',
      org_id: codonic.id,
      input: { reason: 'Envelope parity check' },
      confirm: true,
    });
    expect(adminPerson.isError).toBe(false);
    expect(adminPerson.answer.status).toBe('pending_approval');
    expect(adminPerson.answer.status).not.toBe('released');
    expect('released_under' in adminPerson.answer).toBe(false);
    expect(keysOf(adminPerson.answer)).toEqual(['approval', 'idempotency_key', 'show', 'showing', 'status']);
    expect(adminOperations.filter((op) => op.release === 'person').map((op) => op.name)).toEqual([
      'customer.delete',
    ]);
  });

  test('keep apart: no text of the main server names the admin server or what only it has', async () => {
    const client = await mcp.official({ level: 'administer' });
    const { tools } = await client.listTools();
    const wrong = await whole('main').use('read', { operation: 'customer.list' });
    const text = JSON.stringify([client.getInstructions(), tools, wrong.raw]).replaceAll('customer.list', '');
    expect(text).not.toContain('superseoadmin');
    const main = new Set<string>(mainOperations.map(({ name }) => name));
    const adminOnly = adminOperations.map(({ name }) => name as string).filter((name) => !main.has(name));
    expect(adminOnly.filter((name) => text.includes(name))).toEqual([]);
    await client.close();
  });

  test('keep apart across sentences, screens, agent bar, guide, and English i18n catalog', async () => {
    const mainNames = new Set<string>(mainOperations.map(({ name }) => name));
    const adminOnly = adminOperations
      .map(({ name }) => name as string)
      .filter((name) => !mainNames.has(name));
    const adminWord = /\badmin (app|server)\b/i;

    /**
     * Legitimate shared-file exception: `SignIn.ts` is loaded by both `mainFiles.en` and `adminFiles.en`
     * (`packages/i18n/src/catalog/admin.generated.ts`), and `signIn.failed.not_staff` is exclusively the
     * admin sign-in failure message shown when a non-staff address tries to sign in there.
     */
    const allowlist = new Set<string>(['i18n:signIn.failed.not_staff']);

    const violations: { source: string; match: string; text: string }[] = [];
    const scan = (source: string, text: string | null | undefined) => {
      if (!text || allowlist.has(source)) return;
      if (text.includes('superseoadmin')) violations.push({ source, match: 'superseoadmin', text });
      if (adminWord.test(text)) violations.push({ source, match: 'admin app/server', text });
      for (const op of adminOnly) {
        if (text.includes(op)) violations.push({ source, match: op, text });
      }
    };

    for (const op of mainOperations) {
      scan(`operationSentence:${op.name}`, operationSentence('main', op.name));
    }
    for (const screen of mainScreenManifest.screens) {
      scan(`screenSentence:${screen.name}`, screenSentence('en', 'main', screen.name));
      scan(`agentShows:${screen.name}`, agentShows('en', 'main', screen.name));
    }

    const product = await buildProduct(mcp.app.build, { org_id: codonic.id, name: 'Parity check product' });
    const venue = await buildVenue(mcp.app.build, { network: 'bluesky', name: 'Bluesky parity' });
    const guide = await whole('main').use('guide', {
      product_id: product.id,
      venue_id: venue.id,
      words: 'parity',
    });
    expect(guide.isError).toBe(false);
    expect(guide.answer.status).toBe('ok');
    expect(Array.isArray(guide.answer.data?.rules)).toBe(true);
    for (const [index, rule] of (guide.answer.data.rules as string[]).entries()) {
      scan(`superseo_guide.rules[${index}]`, rule);
    }
    scan('superseo_guide.raw', JSON.stringify(guide.raw));

    const words = await everyWordOf('en');
    for (const [key, message] of Object.entries(words)) {
      // Exclude `Admin*` screen files and any `admin`-prefixed keys.
      if (/^admin/i.test(key)) continue;
      const values =
        typeof message === 'string' ? [message] : Object.values(message as Record<string, string>);
      for (const value of values as string[]) {
        scan(`i18n:${key}`, value);
      }
    }

    expect(violations).toEqual([]);
  });

  test('link to their own app alone', () => {
    for (const server of servers) {
      const { appOrigin } = mcp.app[server].api.config;
      const screen = server === 'main' ? 'Main' : 'AdminOperations';
      expect(linkTo(server, appOrigin, { screen, params: {} })?.startsWith(appOrigin)).toBe(true);
    }
  });
});
