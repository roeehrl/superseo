/**
 * Runs the tests of one part of the repository, as a job of .github/workflows does (chapter 26 section 16).
 *
 *   node scripts/ci/test.ts <part> [<shard>/<shards>]    services/api 2/4
 *   node scripts/ci/test.ts --matrix                     the jobs of the parts that every change runs
 *
 * Every package is in one part, so a new one cannot be left out: --matrix fails until it is in a part. A test that
 * was skipped fails the part, unless its file is on the list of switched-off.ts. PostgreSQL and Redis have to be up.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { finish, output, root, say, summarize } from './common.ts';
import { readList, type SwitchedOff } from './switched-off.ts';

interface Part {
  /** What the job is called. A name with "Isolation" in it is not run a second time: see attempts.ts. */
  name: string;
  packages: readonly string[];
  /** Over how many machines it goes. Only a part of one package is divided. */
  shards: number;
  /** When it runs. The broker needs a real browser and a jail, and runs at every merge and every night. */
  when: 'change' | 'merge';
}

export const parts: Readonly<Record<string, Part>> = {
  database: {
    name: 'Isolation, policies and migrations',
    packages: ['services/db'],
    shards: 1,
    when: 'change',
  },
  api: { name: 'Routes, parity and contract', packages: ['services/api'], shards: 5, when: 'change' },
  worker: { name: 'Worker', packages: ['services/worker'], shards: 2, when: 'change' },
  packages: {
    name: 'Tools, guardrails, adapters and collectors',
    packages: [
      'packages/api-contract',
      'packages/api-client',
      'packages/mcp',
      'packages/guardrails',
      'packages/llm',
      'packages/agents',
      'packages/connectors',
      'packages/browser-protocol',
      'packages/sealing',
      'packages/i18n',
      'packages/testing',
    ],
    shards: 1,
    when: 'change',
  },
  app: {
    name: 'Main app screens',
    packages: ['apps/app'],
    shards: 4,
    when: 'change',
  },
  screens: {
    name: 'Screens',
    packages: ['packages/ui', 'packages/screens', 'apps/admin'],
    shards: 1,
    when: 'change',
  },
  broker: { name: 'Broker', packages: ['services/broker'], shards: 1, when: 'merge' },
};

/** What is wrong with the parts, against the packages that there are. */
export function partProblems(
  packages: readonly string[],
  of: Readonly<Record<string, Part>> = parts,
): string[] {
  const all = Object.values(of).flatMap((part) => part.packages);
  return [
    ...packages
      .filter((name) => !all.includes(name))
      .map((name) => `${name} is in no part of scripts/ci/test.ts`),
    ...all
      .filter((name) => !packages.includes(name))
      .map((name) => `${name} is in a part, and is no package`),
    ...all.filter((name, at) => all.indexOf(name) !== at).map((name) => `${name} is in two parts`),
    ...Object.entries(of)
      .filter(([, part]) => part.shards > 1 && part.packages.length > 1)
      .map(([key]) => `${key} has more than one package and cannot be divided`),
  ];
}

export const jobs = (of: Readonly<Record<string, Part>> = parts) =>
  Object.entries(of)
    .filter(([, { when }]) => when === 'change')
    .flatMap(([part, { name, shards }]) =>
      Array.from({ length: shards }, (_, at) => ({
        part,
        shard: `${at + 1}/${shards}`,
        name: shards === 1 ? name : `${name} (${at + 1} of ${shards})`,
      })),
    );

interface Report {
  numPassedTests: number;
  numFailedTests: number;
  testResults: {
    name: string;
    startTime: number;
    endTime: number;
    assertionResults: { status: string; fullName: string }[];
  }[];
}

/** The tests that did not run, in files that are not on the list. */
export function notRun(report: Report, listed: ReadonlySet<string>, from = root): string[] {
  return report.testResults.flatMap(({ name, assertionResults }) => {
    const file = relative(from, name);
    if (listed.has(file)) return [];
    return assertionResults
      .filter(({ status }) => status !== 'passed' && status !== 'failed')
      .map(({ status, fullName }) => `${file}: "${fullName.trim()}" did not run (${status})`);
  });
}

/** The files of the list in which a test may be skipped here. One that waits for this very system may not. */
export const mayBeSkipped = (
  list: readonly Pick<SwitchedOff, 'file' | 'runs_on'>[],
  here: NodeJS.Platform,
): ReadonlySet<string> => new Set(list.filter(({ runs_on }) => runs_on !== here).map(({ file }) => file));

function runPart(key: string, shard: string | undefined): void {
  const part = parts[key];
  if (part === undefined) throw new Error(`The parts are ${Object.keys(parts).join(', ')}`);
  if (shard !== undefined && !/^[1-9]\d?\/[1-9]\d?$/.test(shard)) throw new Error(`Not a shard: ${shard}`);
  if (shard !== undefined && shard !== '1/1' && part.packages.length > 1)
    throw new Error(`${key} is not divided`);
  const work = mkdtempSync(join(tmpdir(), 'superseo-tests-'));
  const problems: string[] = [];
  const listed = mayBeSkipped(readList(), process.platform);
  const slowest: { file: string; seconds: number }[] = [];
  let passed = 0;
  let failed = 0;
  for (const folder of part.packages) {
    process.stdout.write(`\n==== ${folder}\n`);
    const file = join(work, `${folder.replaceAll('/', '-')}.json`);
    const { status, error } = spawnSync(
      'pnpm',
      [
        ...['exec', 'vitest', 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${file}`],
        ...(shard === undefined ? [] : [`--shard=${shard}`]),
        '--passWithNoTests',
      ],
      { cwd: join(root, folder), stdio: 'inherit' },
    );
    if (error !== undefined) throw error;
    // Every package goes on after one that failed, so that one run shows all there is.
    if (status !== 0) problems.push(`${folder} failed`);
    if (!existsSync(file)) {
      if (
        status === 0 &&
        globSync('**/*.test.ts*', { cwd: join(root, folder), exclude: ['**/node_modules'] }).length > 0
      )
        problems.push(`${folder} left no report`);
      continue;
    }
    const report = JSON.parse(readFileSync(file, 'utf8')) as Report;
    passed += report.numPassedTests;
    failed += report.numFailedTests;
    problems.push(...notRun(report, listed));
    for (const { name, startTime, endTime } of report.testResults) {
      slowest.push({ file: relative(root, name), seconds: (endTime - startTime) / 1000 });
    }
  }
  rmSync(work, { recursive: true, force: true });
  slowest.sort((a, b) => b.seconds - a.seconds);
  summarize(
    [
      `### ${part.name}${shard === undefined || shard === '1/1' ? '' : ` ${shard}`}`,
      `${passed} passed, ${failed} failed. The slowest files:`,
      '',
      ...slowest.slice(0, 5).map(({ file, seconds }) => `- ${file}: ${seconds.toFixed(1)} s`),
      '',
    ].join('\n'),
  );
  finish(problems, `All of ${part.packages.join(', ')} passed.`);
}

if (import.meta.main) {
  const [part, shard] = process.argv.slice(2);
  if (part === '--matrix') {
    const packages = globSync('{apps,packages,services}/*/package.json', { cwd: root })
      .map((path) => path.replace('/package.json', ''))
      .sort();
    finish(partProblems(packages), `${packages.length} packages in ${Object.keys(parts).length} parts.`);
    output('tests', JSON.stringify(jobs()));
  } else if (part === undefined) {
    say('error', `Name a part: ${Object.keys(parts).join(', ')}`);
    process.exitCode = 2;
  } else runPart(part, shard);
}
