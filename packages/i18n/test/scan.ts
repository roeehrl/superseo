/** Reads source files with the TypeScript parser: the keys they use, and the text they write themselves. */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const repository = fileURLToPath(new URL('../../../', import.meta.url));

/** The source files of apps, packages and services, without tests, fakes, builders and the catalogs. */
export function sourceFiles(): string[] {
  return ['apps', 'packages', 'services']
    .flatMap((top) =>
      globSync(`${top}/*/src/**/*.{ts,tsx}`, {
        cwd: repository,
        exclude: (path) => path.includes('node_modules'),
      }),
    )
    .filter(
      (path) => !/(?:\.test\.tsx?$|\/test\/|^packages\/testing\/|^packages\/i18n\/src\/catalog\/)/.test(path),
    )
    .sort();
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
  /** The literal keys given to `t`, `translate` or `translator`, by a file that uses this package. */
  readonly asked: string[];
}

export function keysIn(path: string, text: string): KeyUse {
  const literals: string[] = [];
  const asked: string[] = [];
  const translates = path.startsWith('packages/i18n/') || /from '@superseo\/i18n'/.test(text);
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

const textAttributes = new Set([
  'title',
  'label',
  'placeholder',
  'alt',
  'accessibilityLabel',
  'accessibilityHint',
  'aria-label',
]);
const hasLetters = /\p{L}/u;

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
