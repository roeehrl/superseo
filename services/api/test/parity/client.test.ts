/**
 * Check 2 of the parity test (chapter 26 section 3): the front end calls no address of the API that has no line.
 *
 * It holds in three steps. `packages/api-client` can only make the addresses of the registry, and here each of
 * them is asked of the servers as they are built. No other code of the apps, of the engine they share or of the
 * design kit reaches the network, but for the edge in `packages/screens/src/platform`, and an address that is
 * written out is one of the second list. And no build holds the address of an API: a page learns it when it
 * starts, from `/config.json`.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { createApiClient } from '@superseo/api-client';
import { otherRouteOf, type Server } from '@superseo/api-contract/ops';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { registries, servers } from './names.ts';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (path: string) => readFileSync(`${repository}${path}`, 'utf8');

/** What a person's browser or phone runs. Tests and the pages of the kit's gallery are not in a build. */
const frontEnd = [
  'apps/*/*.ts',
  'apps/*/app/**/*.{ts,tsx}',
  'apps/*/src/**/*.{ts,tsx}',
  'packages/{screens,ui,api-client,i18n,sealing}/src/**/*.{ts,tsx}',
]
  .flatMap((pattern) => globSync(pattern, { cwd: repository }))
  .filter((path) => !/\.test\.tsx?$|\/test\/|\/testing\/|\/gallery\.tsx$|vitest\.config\.ts$/.test(path))
  .sort();

/** The edge, and the client itself. */
const reachesOut = /^packages\/screens\/src\/platform\/|^packages\/api-client\/src\/index\.ts$/;
const waysOut: ReadonlySet<string> = new Set([
  'fetch',
  'EventSource',
  'WebSocket',
  'XMLHttpRequest',
  'sendBeacon',
  'WebTransport',
]);
const globals: ReadonlySet<string> = new Set(['globalThis', 'window', 'self', 'global', 'navigator']);
const libraries =
  /^(?:axios|ky|got|undici|superagent|node-fetch|cross-fetch|ofetch|expo\/fetch|(?:node:)?(?:http|https|http2|net|tls)|socket\.io-client|ws)(?:\/|$)/;

function parse(path: string, text: string): ts.SourceFile {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}
function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

/** Whether a name stands for the global of that name, and not for a type, a field or something of the file. */
function isGlobal(node: ts.Identifier, own: ReadonlySet<string>): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return ts.isIdentifier(parent.expression) && globals.has(parent.expression.text);
  }
  if (own.has(node.text) || ts.isTypeQueryNode(parent) || ts.isTypeReferenceNode(parent)) return false;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  return !(
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessor(parent) ||
      ts.isJsxAttribute(parent)) &&
    parent.name === node
  );
}

/** The names that the file gives to something of its own: a parameter, a constant, an import. */
function ownNames(source: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  walk(source, (node) => {
    if (
      (ts.isParameter(node) ||
        ts.isVariableDeclaration(node) ||
        ts.isBindingElement(node) ||
        ts.isImportSpecifier(node) ||
        ts.isFunctionDeclaration(node)) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name)
    ) {
      names.add(node.name.text);
    }
  });
  return names;
}

function callsOut(path: string, text: string): string[] {
  const source = parse(path, text);
  const own = ownNames(source);
  const found: string[] = [];
  walk(source, (node) => {
    const line = () => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    if (ts.isIdentifier(node) && waysOut.has(node.text) && isGlobal(node, own)) {
      found.push(`${path}:${line()}: ${node.text}`);
    }
    if (ts.isStringLiteral(node) && libraries.test(node.text)) {
      const from = node.parent;
      const imported =
        ts.isImportDeclaration(from) ||
        ts.isExportDeclaration(from) ||
        (ts.isCallExpression(from) && from.expression.kind === ts.SyntaxKind.ImportKeyword);
      if (imported) found.push(`${path}:${line()}: ${node.text}`);
    }
  });
  return found;
}

/** The addresses of an API that a file writes out. `x` stands for a part that is filled in, and what is put behind
 * a whole part, such as the query, is left out. */
function addressesIn(path: string, text: string): string[] {
  const found: string[] = [];
  walk(parse(path, text), (node) => {
    let written: string | undefined;
    if (ts.isStringLiteralLike(node)) written = node.text;
    if (ts.isTemplateExpression(node)) {
      written = node.templateSpans.reduce(
        (before, { literal }) =>
          `${before}${before === '' || before.endsWith('/') ? 'x' : '?'}${literal.text}`,
        node.head.text,
      );
    }
    const address = written?.match(
      /(?:^|^x|^https?:\/\/[^/]+)(\/(?:v1|auth|oauth|hooks|\.well-known)\/[^\s?#]*)/,
    )?.[1];
    if (address !== undefined) found.push(address);
  });
  return found;
}

const serversOf = (path: string): readonly Server[] =>
  path.startsWith('apps/app/') ? ['main'] : path.startsWith('apps/admin/') ? ['admin'] : servers;
const isKnown = (path: string, address: string) =>
  serversOf(path).some((server) =>
    ['GET', 'POST'].some((method) => otherRouteOf(server, method, address) !== undefined),
  );

/** Hosts of an API in the text of a build: ours, and those of the computer that made it. */
const hostsIn = (text: string): string[] => [
  ...new Set(
    text.match(/(?:admin-)?api\.superseo[\w.-]*|\b(?:localhost|127\.0\.0\.1):(?:8080|8090)\b/g) ?? [],
  ),
];

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

describe('2: the client', () => {
  test.each(servers)('calls each line of the %s server at the route that serves it', async (server) => {
    const { http } = app[server];
    await http.ready();
    const asked: { method: string; path: string; type: string | null }[] = [];
    const answer = { status: 'refused', refusal: { reason: 'not_found' } };
    const options = {
      baseUrl: 'https://api.example',
      newKey: () => 'one-key',
      fetch: async (address: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(address));
        const type = new Headers(init?.headers).get('content-type');
        asked.push({ method: init?.method ?? 'GET', path: url.pathname, type });
        return Response.json(answer);
      },
    };
    const client = createApiClient({ ...options, server } as Parameters<typeof createApiClient>[0]);
    const call = client.call as (name: string, input: object) => Promise<unknown>;
    for (const line of registries[server]) {
      await expect(call(line.name, {})).resolves.toEqual(answer);
      const { method = '', path = '' } = asked.at(-1) ?? {};
      expect(method, line.name).toBe(line.effect === 'READ' ? 'GET' : 'POST');
      expect(http.hasRoute({ method: method as 'GET', url: path }), `${line.name}: ${method} ${path}`).toBe(
        true,
      );
    }
    expect(asked).toHaveLength(registries[server].length);
  });
});

describe('2: the front end', () => {
  test('reaches the network through the client and the edge of the platform alone', () => {
    expect(frontEnd.some((path) => path.startsWith('packages/screens/src/platform/'))).toBe(true);
    const found = frontEnd
      .filter((path) => !reachesOut.test(path))
      .flatMap((path) => callsOut(path, read(path)));
    expect(found).toEqual([]);
  });

  test('writes out no address of the API but those of the second list', () => {
    const wrong = frontEnd
      .filter((path) => path !== 'packages/api-client/src/index.ts')
      .flatMap((path) =>
        addressesIn(path, read(path))
          .filter((address) => !isKnown(path, address))
          .map((address) => `${path}: ${address}`),
      );
    expect(wrong).toEqual([]);
  });

  test('depends on no library that makes calls', () => {
    for (const folder of [
      'apps/app',
      'apps/admin',
      'packages/screens',
      'packages/ui',
      'packages/api-client',
    ]) {
      const { dependencies = {} } = JSON.parse(read(`${folder}/package.json`)) as {
        dependencies?: Record<string, string>;
      };
      expect(
        Object.keys(dependencies).filter((name) => libraries.test(name)),
        folder,
      ).toEqual([]);
    }
  });

  test('a call that goes around the client is found, and a name that only looks like one is not', () => {
    const wrong = `
      import axios from 'axios';
      await fetch('/v1/fact/list');
      const own = { fetch };
      window.fetch(address);
      new WebSocket(address);
      navigator.sendBeacon(address);`;
    expect(callsOut('a.ts', wrong).map((line) => line.split(': ')[1])).toEqual([
      'axios',
      'fetch',
      'fetch',
      'fetch',
      'WebSocket',
      'sendBeacon',
    ]);
    const right = `
      interface Edge { readonly fetch: typeof fetch }
      const make = (edge: Edge) => edge.fetch(address);
      const run = ({ fetch }: Edge) => fetch(address);`;
    expect(callsOut('a.ts', right)).toEqual([]);
  });

  test('an address with no line is found', () => {
    const file = 'go(`$'.concat(
      '{api}/v1/browser-sessions/$',
      '{id}/live$',
      "{query}`); go('/v1/fact/list?limit=1'); go('/lessons');",
    );
    const found = addressesIn('packages/screens/src/a.ts', file);
    expect(found).toEqual(['/v1/browser-sessions/x/live', '/v1/fact/list']);
    expect(found.map((address) => isKnown('packages/screens/src/a.ts', address))).toEqual([true, false]);
    expect(isKnown('apps/admin/src/a.ts', '/v1/browser-sessions/x/live')).toBe(false);
  });
});

/**
 * The builds that are there. One is made with `bash scripts/dev-web.sh app --export`. `PARITY_BUILDS=1`, as before
 * a release, asks for both.
 */
describe('2: a build', () => {
  const folders = ['apps/app/dist/web', 'apps/admin/dist/web'];
  const built = folders.filter((folder) => existsSync(`${repository}${folder}/index.html`));

  test('is there when a release asks for it', () => {
    if (process.env.PARITY_BUILDS === '1') expect(built).toEqual(folders);
    expect(folders).toEqual(expect.arrayContaining(built));
  });

  test('holds no address of an API', () => {
    const found = built.flatMap((folder) =>
      globSync(`${folder}/**/*.{js,html,json,css}`, { cwd: repository })
        .filter((path) => !path.endsWith('/config.json'))
        .flatMap((path) => hostsIn(read(path)).map((host) => `${path}: ${host}`)),
    );
    expect(found).toEqual([]);
  });

  test('an address in a build is found', () => {
    const text =
      'a="https://admin-api.superseo.codonic.dev";b="http://localhost:8080/v1";c="superseo.codonic.dev"';
    expect(hostsIn(text)).toEqual(['admin-api.superseo.codonic.dev', 'localhost:8080']);
  });
});
