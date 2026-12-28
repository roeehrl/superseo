/** The index of the catalogs is made from the folder: a new language is a folder, and a new screen is a file. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { problemsOf, readCatalogs, renderAll, writeWhole } from '../scripts/files.ts';

let folder: string;
let root: URL;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'superseo-words-'));
  root = pathToFileURL(`${folder}/`);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const put = (path: string, text: string) => {
  const file = join(folder, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const words = (name: string) =>
  `import { screenWords } from '../../../../screen-files.ts';\n\nexport default screenWords('${name}', {});\n`;

test('each file is found, and each app gets its own screens and the pages of both', () => {
  put('en/ui.ts', 'export const ui = {};');
  put('en/shell.ts', 'export const shell = {};');
  put('en/screens/main/Lessons.ts', words('Lessons'));
  put('en/screens/main/SignIn.ts', words('SignIn'));
  put('en/screens/admin/AdminAI.ts', words('AdminAI'));
  const files = readCatalogs(root);
  expect(problemsOf(files, root)).toEqual([]);
  const made = renderAll(files);
  expect(made['areas.generated.ts']).toContain('const en = { ...en_shell, ...en_ui } as const;');
  expect(made['main.generated.ts']).toContain("Lessons: () => import('./en/screens/main/Lessons.ts'),");
  expect(made['main.generated.ts']).not.toContain('Admin');
  expect(made['admin.generated.ts']).toContain("SignIn: () => import('./en/screens/main/SignIn.ts'),");
  expect(made['admin.generated.ts']).not.toContain('Lessons');
  expect(made['keys.generated.ts']).toContain('extends Lessons, SignIn, AdminAI {}');
});

test('a file that nobody could load is told, with what to do', () => {
  put('en/ui.ts', 'export const words = {};');
  put('en/screens/main/Dashboard.ts', words('Dashboard'));
  put('en/screens/admin/AdminAI.ts', words('AdminRoutes'));
  put('he/ui.ts', 'export const ui = {};');
  expect(problemsOf(readCatalogs(root), root)).toEqual([
    'he: has a folder and no line in src/locales.ts',
    'en/ui.ts: has to export the const ui',
    'en/screens/main/Dashboard.ts: the main app has no screen of that name',
    "en/screens/admin/AdminAI.ts: has to begin with export default screenWords('AdminAI', {",
  ]);
});

test('a file is written whole, and only when it changes', () => {
  const file = new URL('a.generated.ts', root);
  writeWhole(file, 'one');
  writeWhole(file, 'two');
  expect(readFileSync(file, 'utf8')).toBe('two');
  expect(readdirSync(folder)).toEqual(['a.generated.ts']);
});
