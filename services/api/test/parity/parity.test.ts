/**
 * The parity test of both servers: chapter 01 section 10 and chapter 26 section 3. This file holds the
 * checks on routes and registry, by their number there. The checks on the tools (2, 3, 6, 7), on the screens
 * and on the strings (11, 19) stand in files beside it, each written by who builds that part, over the same
 * `registries` of names.ts.
 */
import { readFileSync } from 'node:fs';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import { agentTypes } from '@superseo/api-contract/manifest/agents';
import { nearestPath, screenOf, unlistedScreens } from '@superseo/api-contract/ops';
import { canBeReleased, isMainOperation } from '@superseo/api-contract/registry';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { findUnbuilt, unbuiltFile } from '../../scripts/unbuilt.ts';
import { alwaysWaits, canRelease, notForPlatformAgents, personOnly, registries, servers } from './names.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

type AnyCall = (name: string, input: unknown) => Promise<{ status: string }>;

describe.each(servers)('the %s server', (server) => {
  const lines = registries[server];
  const other = registries[server === 'main' ? 'admin' : 'main'];

  test('1: every line has a route, and every route a line', async () => {
    const { http, api } = app[server];
    await http.ready();
    const served = [...api.routes.routes].filter(({ method, path }) => http.hasRoute({ method, url: path }));
    expect(served.map(({ entry }) => entry.name)).toEqual(lines.map((line) => line.name));
    expect(new Set(served.map(({ path }) => path)).size).toBe(lines.length);
    const known = new Set(served.map(({ method, path }) => `${method} ${path}`));
    const printed = http.printRoutes({ commonPrefix: false });
    expect(printed.match(/\((?:GET|POST|HEAD|OPTIONS|PUT|PATCH|DELETE)/g)?.length).toBeGreaterThan(0);
    for (const { effect, group, name } of lines) {
      const path = `/v1/${group}/${name.slice(group.length + 1)}`;
      expect(known).toContain(`${effect === 'READ' ? 'GET' : 'POST'} ${path}`);
    }
  });

  test('1: has no route of the other server', () => {
    const own = new Set(lines.map((line) => line.name));
    for (const line of other.filter((entry) => !own.has(entry.name))) {
      const url = `/v1/${line.group}/${line.name.slice(line.group.length + 1)}`;
      for (const method of ['GET', 'POST'] as const)
        expect(app[server].http.hasRoute({ method, url })).toBe(false);
    }
  });

  test('1: every operation has its contract and its handler', async () => {
    const loaded = await app[server].api.routes.loadAll();
    expect(loaded).toHaveLength(lines.length);
  });

  test('4: every `never` line has a screen', () => {
    for (const line of lines) {
      if (line.agents !== 'never') continue;
      const { screen } = line.never;
      const there = screenOf(server, screen) !== undefined || screen in unlistedScreens[server];
      expect(there, `${line.name}: ${screen}`).toBe(true);
    }
  });

  test('9: no DANGER line has the release `none`, and no other line has another', () => {
    const wrong = lines.filter((line) => (line.effect === 'DANGER') === (line.release === 'none'));
    expect(wrong.map((line) => line.name)).toEqual([]);
  });

  test('17: every `never` line is refused to every kind of agent, whatever it is given', async () => {
    const never = lines.filter((line) => line.agents === 'never');
    expect(never).toHaveLength(server === 'main' ? 30 : 16);
    const callers = (
      server === 'main'
        ? [...Object.values(app.agent), app.platformAgent('supervisor'), app.platformAgent('drafter')]
        : Object.values(app.staffAgent)
    ).map((caller) => caller.call as AnyCall);
    for (const line of never) {
      const { screen } = line.never;
      const link = typeof (unlistedScreens[server][screen] ?? nearestPath(server, screen)) === 'string';
      for (const call of callers) {
        expect(await call(line.name, {}), line.name).toMatchObject({
          status: 'refused',
          refusal: {
            reason: 'never',
            next: { screen, ...(link ? { link: expect.stringContaining('https://') } : {}) },
          },
        });
      }
    }
  });
});

test('10: a platform agent holds only lines of the main registry that agents may call', () => {
  const lines = new Map(registries.main.map((line) => [line.name, line]));
  for (const type of agentTypes) {
    const inModes = type.modes.flatMap((mode) => [...mode.operations]);
    for (const name of [...agentOperations(type.key), ...inModes]) {
      expect(isMainOperation(name), `${type.key}: ${name}`).toBe(true);
      expect(lines.get(name)?.agents, `${type.key}: ${name}`).not.toBe('never');
      expect(notForPlatformAgents, type.key).not.toContain(name);
    }
  }
});

test('16: five `person` lines can answer `released`, seven never do, and none of the admin server', () => {
  const waits = registries.main.filter((line) => line.release === 'person' || line.release === 'by_state');
  const names = (released: boolean) =>
    waits
      .filter((line) => canBeReleased(line) === released)
      .map((line) => line.name)
      .sort();
  expect(names(true)).toEqual(canRelease);
  expect(names(false)).toEqual(alwaysWaits);
  expect(registries.admin.filter(canBeReleased).map((line) => line.name)).toEqual([]);
});

test('17: only a person gives, declines, renews or resumes a standing approval', () => {
  const lines = new Map(registries.main.map((line) => [line.name, line.agents]));
  for (const name of personOnly) expect(lines.get(name), name).toBe('never');
});

describe('what is left to build', () => {
  const committed: unknown = JSON.parse(readFileSync(unbuiltFile, 'utf8'));
  const list = findUnbuilt();

  test('is on the committed list', () => {
    expect(committed, 'run: pnpm --filter @superseo/api generate').toEqual(list);
  });

  test.each(servers)(
    'is every operation of the %s server without a handler, and no other',
    async (server) => {
      const loaded = await app[server].api.routes.loadAll();
      const unbuilt = loaded.filter(({ handler }) => 'unbuilt' in handler).map(({ entry }) => entry.name);
      expect(list[server]).toEqual(unbuilt);
    },
  );

  test('answers 501, and never as if it were done', async () => {
    for (const server of servers) {
      const [name] = list[server];
      const line = registries[server].find((entry) => entry.name === name && entry.agents !== 'never');
      if (line === undefined) continue;
      const caller = (server === 'main' ? app.as.owner : app.staff.owner) as unknown as { call: AnyCall };
      await expect(caller.call(line.name, {}), line.name).rejects.toMatchObject({ status: 501 });
    }
  });
});
