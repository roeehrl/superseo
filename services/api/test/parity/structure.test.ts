/** What the shape of the code promises: chapter 26 section 3, check 5, and chapter 25 section 1. */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (path: string) => readFileSync(`${repository}${path}`, 'utf8');
const filesIn = (folder: string) => globSync(`${folder}/**/*.ts`, { cwd: repository }).sort();
const importsOf = (text: string) =>
  [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');

test('only the release step can make a grant, only step.ts writes standing rows, and only dispatchers call senders', () => {
  const importers = filesIn('services/api/src').filter((file) => read(file).match(/\bmintGrant\b/) !== null);
  expect(importers).toEqual(['services/api/src/pipeline/grant.ts', 'services/api/src/pipeline/release.ts']);

  const standingRowUsers = [...filesIn('services/api/src'), ...filesIn('services/worker/src')].filter(
    (file) => !file.includes('/test/') && read(file).includes('standing-row.ts'),
  );
  expect(standingRowUsers).toEqual(['services/api/src/domain/release/step.ts']);

  const approvedSendsImporters = filesIn('services/worker/src').filter(
    (file) =>
      !file.endsWith('.test.ts') &&
      importsOf(read(file)).some((from) => /approved_sends_jobs\/index\.ts$/.test(from)),
  );
  expect(approvedSendsImporters).toEqual(['services/worker/src/jobs/send.approved.ts']);

  const leaveImporters = filesIn('services/worker/src').filter((file) => {
    if (file.endsWith('.test.ts') || file === 'services/worker/src/sending/index.ts') return false;
    return /import\s+\{[^}]*\bleave\b[^}]*\}\s+from\s+['"][^'"]*sending\/(?:index|leave)\.ts['"]/.test(
      read(file),
    );
  });
  expect(leaveImporters).toEqual([
    'services/worker/src/approved_sends_jobs/index.ts',
    'services/worker/src/sequence_mail_jobs/send.ts',
  ]);
});

test('a route file declares, and reaches into neither the pipeline nor another route file', () => {
  const wrong = filesIn('services/api/src/routes').flatMap((file) =>
    importsOf(read(file))
      .filter((from) => !file.endsWith('.generated.ts') && /\/pipeline\/|\/server\/|\/compose\.ts/.test(from))
      .map((from) => `${file} imports ${from}`),
  );
  expect(wrong).toEqual([]);
});

test('no package depends on a service, except the test data on the types of the schema', () => {
  const wrong = filesIn('packages').flatMap((file) =>
    file.includes('node_modules')
      ? []
      : importsOf(read(file))
          .filter((from) => /^@superseo\/(api|worker|broker)(\/|$)/.test(from) || /\/services\//.test(from))
          .map((from) => `${file} imports ${from}`),
  );
  expect(wrong).toEqual([]);
});

test('the main routes read nothing of the admin routes, and the other way', () => {
  for (const [own, other] of [
    ['main', 'admin'],
    ['admin', 'main'],
  ] as const) {
    const wrong = filesIn(`services/api/src/routes/${own}`).filter((file) =>
      importsOf(read(file)).some((from) => new RegExp(`(routes|ops|\\.\\.)/${other}/`).test(from)),
    );
    expect(wrong).toEqual([]);
  }
});

test('each group with a built operation has its test file, with the tests that every operation passes', () => {
  for (const server of ['main', 'admin']) {
    for (const path of globSync(`packages/api-contract/openapi/${server}/*.generated.json`, {
      cwd: repository,
    })) {
      const group = path.replace(/^.*\/|\.generated\.json$/g, '');
      const file = `services/api/test/routes/${server}/${group}.test.ts`;
      expect(existsSync(`${repository}${file}`), file).toBe(true);
      expect(read(file), file).toMatch(new RegExp(`conforms\\(\\s*'${server}',\\s*'${group}'`));
    }
  }
});
