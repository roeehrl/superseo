/** Reads source files with the TypeScript parser: the keys they use, and the text they write themselves. */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import ts from 'typescript';

export const repository = fileURLToPath(new URL('../../../', import.meta.url));

/** The source files of apps, packages and services, without tests, fakes, builders and the catalogs. */
export function sourceFiles(): string[] {
  return ['apps/*/src', 'apps/*/app', 'packages/*/src', 'services/*/src']
    .flatMap((folder) =>
      globSync(`${folder}/**/*.{ts,tsx}`, {
        cwd: repository,
        exclude: (path) => path.includes('node_modules'),
      }),
    )
    .filter(
      (path) =>
        !/(?:\.test\.tsx?$|\/test\/|^packages\/screens\/src\/testing\/|^packages\/ui\/.*\/gallery\.tsx$|^packages\/testing\/|^packages\/i18n\/src\/catalog\/)/.test(
          path,
        ),
    )
    .sort();
}

/** The screens of both lists that have no folder yet. */
export function screensToBuild(): string[] {
  const lists = { app: mainScreenManifest.screens, admin: adminScreenManifest.screens };
  return Object.entries(lists).flatMap(([app, screens]) => {
    const there = new Set(
      globSync(`apps/${app}/src/screens/*/*/index.tsx`, { cwd: repository }).map((path) =>
        path.split('/').at(-2),
      ),
    );
    return screens.map(({ name }) => name).filter((name) => !there.has(name));
  });
}

export const read = (path: string): string => readFileSync(`${repository}${path}`, 'utf8');

function parse(path: string, text: string): ts.SourceFile {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

export interface KeyUse {
  /** Every text literal of the file: a key may be kept in a table and translated elsewhere. */
  readonly literals: string[];
  /** The literal keys given to `t`, `translate` or `translator`, by a file that uses this package or the engine's own `t`. */
  readonly asked: string[];
}

export function keysIn(path: string, text: string): KeyUse {
  const literals: string[] = [];
  const asked: string[] = [];
  const translates = path.startsWith('packages/i18n/') || /from '@superseo\/(?:i18n|screens)/.test(text);
  walk(parse(path, text), (node) => {
    if (ts.isStringLiteralLike(node)) literals.push(node.text);
    if (!translates || !ts.isCallExpression(node)) return;
    const callee = node.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
    const place = name === 't' ? 0 : name === 'translate' ? 1 : -1;
    const key = place < 0 ? undefined : node.arguments[place];
    if (key !== undefined && ts.isStringLiteralLike(key)) asked.push(key.text);
  });
  return { literals, asked };
}

/** What a piece of the kit, or a platform, shows or reads to a person. */
const textAttributes = new Set([
  'title',
  'label',
  'placeholder',
  'alt',
  'accessibilityLabel',
  'accessibilityHint',
  'aria-label',
  'closeLabel',
  'countLabel',
  'stateLabel',
  'eyebrow',
  'lead',
  'caption',
  'hint',
  'note',
  'error',
  'reason',
  'sentence',
  'detail',
  'head',
]);
/** The name of the product is the same in every language. */
const hasLetters = {
  test: (text: string) => /\p{L}/u.test(text.replaceAll('SuperSEO', '')),
};

/** The text that a screen writes itself, where only the catalog may (05 section 7). */
export function literalTextIn(path: string, text: string): string[] {
  const found: string[] = [];
  const source = parse(path, text);
  const at = (node: ts.Node, words: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.push(`${path}:${line + 1}: "${words.trim()}"`);
  };
  walk(source, (node) => {
    if (ts.isJsxText(node) && hasLetters.test(node.text)) at(node, node.text);
    if (ts.isJsxAttribute(node) && textAttributes.has(node.name.getText(source))) {
      const value = node.initializer;
      const literal = value && ts.isJsxExpression(value) ? value.expression : value;
      if (literal && ts.isStringLiteralLike(literal) && hasLetters.test(literal.text)) at(node, literal.text);
    }
    if (ts.isJsxExpression(node) && node.parent && ts.isJsxElement(node.parent)) {
      const value = node.expression;
      if (value && ts.isStringLiteralLike(value) && hasLetters.test(value.text)) at(node, value.text);
    }
  });
  return found;
}
