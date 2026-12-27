/**
 * Every query on a customer's table names the organization (02 section 4). The policies of the database keep the
 * rows of others out, and the column is what the index begins with: a query without it reads the rows of every
 * customer to drop them again.
 *
 * It reads the source: each `selectFrom`, `updateTable` and `deleteFrom` of Kysely to the end of its chain, and each
 * piece of SQL. A piece counts as naming it where it, or a piece or a function of the same file that it is made of,
 * says `org_id` or `orgId`.
 */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, test } from 'vitest';

const source = fileURLToPath(new URL('../../src/', import.meta.url));
const schema = readFileSync(new URL('../../../db/src/schema.generated.ts', import.meta.url), 'utf8');

/** What reads over all customers, or rows of the platform in a table that holds both, with its reason. */
const overAll: readonly (readonly [path: RegExp, why: string])[] = [
  [/^routes\/admin\//, 'the admin server, whose lines are about every organization'],
  [/^domain\/evaluations\//, 'the playbooks and the instructions of the platform'],
  [/^domain\/instructions\/platform(-service)?\.ts$/, 'the layers of the platform'],
  [/^domain\/knowledge\/decide\.ts$/, 'the shared knowledge base'],
  [/^domain\/fleet\/(publish|releases|platform|notifier)\.ts$/, 'the figures of the fleet for the admin app'],
  [/^domain\/models\//, 'the models, their routes and their use, for the admin app'],
  [/^domain\/access\/view_as\.ts$/, 'the sessions of support, for the admin app'],
  [/^domain\/people\/requests\.ts$/, 'the requests for the platform owner'],
  [
    /^domain\/(access\/people|fleet\/names|connections\/connectors)\.ts$/,
    'the names of organizations, for the admin app',
  ],
  [/^domain\/access\/audit\.ts$/, 'the log of the platform, for the admin app'],
  [/^domain\/controls\/plans\.ts$/, 'the plans that are on sale, whose limits are of no organization'],
  [
    /^(oauth|auth\/test)\/|^hub\/still\.ts$|^domain\/access\/whoami\.ts$|^domain\/gui\/views\.ts$/,
    'a login or a token of either server, read by the id that the call itself carries. On the admin server, and before it is approved, it has no organization',
  ],
  [/^domain\/venues\/changes\.ts$/, 'the requests of every customer for a place in the catalog'],
];

/** Records that the platform keeps for itself, which only say which organization they are about. */
const platforms: ReadonlySet<string> = new Set(['platform_approvals', 'support_sessions']);

const named = /org_id|orgId/;
const interfaces = new Map(
  [...schema.matchAll(/^export interface (\w+) \{([^}]*)\}/gm)].map(([, name, body]) => [name, body ?? '']),
);
const ofCustomers: ReadonlySet<string> = new Set(
  [...(interfaces.get('DB') ?? '').matchAll(/^ {2}(\w+): (\w+);/gm)].flatMap(([, table, type]) =>
    table !== undefined && !platforms.has(table) && /^ {2}org_id:/m.test(interfaces.get(type) ?? '')
      ? [table]
      : [],
  ),
);

/** The queries of one file that name no organization, as `line table`. */
function unnamed(text: string): string[] {
  const file = ts.createSourceFile('one.ts', text, ts.ScriptTarget.Latest, true);
  /** What each name of the file is made as, for the pieces that a query is put together from. */
  const pieces = new Map<string, ts.Node[]>();
  const collect = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name !== undefined) {
      const name = node.name.getText();
      pieces.set(name, [...(pieces.get(name) ?? []), node]);
    }
    ts.forEachChild(node, collect);
  };
  collect(file);
  const names = (node: ts.Node): boolean => {
    if (named.test(node.getText())) return true;
    const seen = new Set<string>();
    const look = (inner: ts.Node): boolean => {
      if (!ts.isIdentifier(inner) || seen.has(inner.text)) return ts.forEachChild(inner, look) ?? false;
      seen.add(inner.text);
      return (pieces.get(inner.text) ?? []).some((made) => named.test(made.getText()) || look(made));
    };
    return ts.isTaggedTemplateExpression(node) && look(node.template);
  };

  const wrong: string[] = [];
  const check = (node: ts.Node, whole: ts.Node, tables: readonly string[]): void => {
    const own = tables.filter((table) => ofCustomers.has(table));
    if (own.length === 0 || names(whole)) return;
    wrong.push(`${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${own.join(', ')}`);
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ['selectFrom', 'updateTable', 'deleteFrom'].includes(node.expression.name.text)
    ) {
      let whole: ts.Node = node;
      while (
        ts.isPropertyAccessExpression(whole.parent) ||
        (ts.isCallExpression(whole.parent) && whole.parent.expression === whole)
      ) {
        whole = whole.parent;
      }
      const [table] = node.arguments;
      if (table !== undefined && ts.isStringLiteral(table)) check(node, whole, table.text.split(' ', 1));
    }
    if (ts.isTaggedTemplateExpression(node) && /^sql\b/.test(node.tag.getText())) {
      const words = [...node.template.getText().matchAll(/\b(?:from|join|update)\s+(\w+)/g)];
      check(
        node,
        node,
        words.flatMap(([, table]) => table ?? []),
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return wrong;
}

test('a query that names no organization is found, and one that does is not', () => {
  expect(ofCustomers.size).toBeGreaterThan(100);
  expect(
    unnamed(`
      const mine = sql\`a.org_id = \${id}\`;
      trx.selectFrom('tasks').select('id').where('id', '=', id).execute();
      trx.selectFrom('tasks').select('id').where('org_id', '=', orgId).execute();
      sql\`select a.id from accounts a where a.id = \${id}\`;
      sql\`select a.id from accounts a where \${mine}\`;
      trx.selectFrom('venues').select('id').execute();`),
  ).toEqual(['3 tasks', '5 accounts']);
});

test("every query on a customer's table names the organization", () => {
  const files = globSync('**/*.ts', { cwd: source }).filter(
    (path) => !/\.test\.ts$|\.fixture\.ts$|\/test\/|^testing\.ts$|^browser\//.test(path),
  );
  const wrong = files
    .filter((path) => !overAll.some(([is]) => is.test(path)))
    .flatMap((path) => unnamed(readFileSync(`${source}${path}`, 'utf8')).map((line) => `${path}:${line}`));
  expect(wrong).toEqual([]);
  for (const [is, why] of overAll) {
    expect(
      files.some((path) => is.test(path)),
      `${is} names no file, and was for ${why}`,
    ).toBe(true);
  }
});
