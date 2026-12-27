/**
 * The tests that do not run (chapter 26 section 16, rule 1): a test that is switched off needs a dated note and a
 * name. They are counted, and one that is not on the list, switched-off.json, fails.
 *
 *   node scripts/ci/switched-off.ts
 *
 * It finds skip, todo, fixme, fails and only, and the two that depend on something, skipIf and runIf. It finds a second
 * try too, which would let a test fail and then pass (rule 4). test.ts asks here as well, for what was skipped when
 * the tests ran.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { finish, root, summarize } from './common.ts';

export interface SwitchedOff {
  file: string;
  /** What stands before the call, as `test.skipIf`, and how often it stands in the file. */
  form: string;
  times: number;
  /** The day it was switched off. */
  since: string;
  /** Whose it is: the area that has to switch it on again. */
  owner: string;
  why: string;
  /** The one system that has what it needs, as `process.platform` says it. There it may not be skipped. */
  runs_on?: NodeJS.Platform;
}

const forms =
  /(?<![\w.])((?:describe|suite|it|test|context|ctx)(?:\.(?:concurrent|sequential|each|describe|serial))*\.(?:skipIf|runIf|skip|todo|fixme|only|fails))\b/g;
/** Vitest takes it in the options of a test too. Playwright knows it in its settings alone. */
const again = { test: /\bretry:\s*[1-9]/, settings: /\b(?:retry|retries):\s*[1-9]/ };

export function findForms(text: string): string[] {
  // A comment may speak of one.
  const code = text.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');
  return [...code.matchAll(forms)].map(([, form = '']) => form);
}

const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

/** What the files hold against what the list allows. */
export function compare(
  found: ReadonlyMap<string, readonly string[]>,
  list: readonly SwitchedOff[],
): string[] {
  const problems: string[] = [];
  const listed = new Set<string>();
  for (const entry of list) {
    const { file, form, times, since, owner, why } = entry;
    const key = `${file} ${form}`;
    if (listed.has(key)) problems.push(`${key} is on the list twice`);
    listed.add(key);
    if (!isDay(since)) problems.push(`${key}: "since" is no day`);
    if (owner.trim() === '' || why.trim().length < 10)
      problems.push(`${key} needs an owner and a reason on the list`);
    if (form.endsWith('.only'))
      problems.push(`${key}: "only" switches all the others off, and cannot be on the list`);
    const now = found.get(file)?.filter((one) => one === form).length ?? 0;
    if (now !== times) problems.push(`${file} has ${now} of ${form}, and the list says ${times}`);
  }
  for (const [file, all] of found) {
    for (const form of new Set(all)) {
      if (!listed.has(`${file} ${form}`)) problems.push(`${file} has ${form}, which is not on the list`);
    }
  }
  return problems;
}

export const readList = (): SwitchedOff[] =>
  JSON.parse(readFileSync(new URL('switched-off.json', import.meta.url), 'utf8')) as SwitchedOff[];

const testFiles = (): string[] =>
  ['apps', 'packages', 'services'].flatMap((folder) =>
    globSync(`${folder}/**/*.{test,spec}.{ts,tsx}`, {
      cwd: root,
      exclude: (path) => /(?:^|\/)(?:node_modules|dist)$/.test(path),
    }),
  );
const settings = () => [
  ...globSync('{apps,packages,services}/*/{vitest*,playwright*}.config.ts', { cwd: root }),
  'vitest.config.ts',
  'apps/app/e2e/support/config.ts',
  'scripts/ci/e2e/playwright.config.js',
];

if (import.meta.main) {
  const found = new Map<string, string[]>();
  const problems: string[] = [];
  const files = { test: testFiles(), settings: settings() };
  for (const kind of ['test', 'settings'] as const) {
    for (const file of files[kind]) {
      if (!existsSync(`${root}${file}`)) continue;
      const text = readFileSync(`${root}${file}`, 'utf8');
      const own = findForms(text);
      if (own.length > 0) found.set(file, own);
      if (again[kind].test(text)) {
        problems.push(`${file} tries a test again. One that fails and then passes is a fault`);
      }
    }
  }
  const list = readList();
  problems.push(...compare(found, list));
  const count = list.reduce((sum, { times }) => sum + times, 0);
  summarize(`Tests that are switched off, or run only where something holds: ${count}`);
  finish(problems, 'Each of them is on the list, with its day, its owner and its reason.');
}
