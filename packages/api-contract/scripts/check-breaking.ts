/**
 * Compares the committed description of the API with the one of an earlier commit, and fails when a change
 * breaks a caller of it.
 *
 *   pnpm --filter @superseo/api-contract check:breaking <commit or tag of the last release>
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findBreaking, findBreakingEnvelope } from './breaking.ts';
import { committedGroups, envelopeFile, readPart, type ServerName, servers } from './openapi-files.ts';

const [release] = process.argv.slice(2);
if (release === undefined || !/^[\w./-]+$/.test(release) || release.startsWith('-')) {
  process.stderr.write('Name the commit or the tag of the last release\n');
  process.exit(2);
}
const cwd = fileURLToPath(new URL('..', import.meta.url));
const git = (...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const pathsOf = (text: string): Record<string, unknown> =>
  (JSON.parse(text) as { paths: Record<string, unknown> }).paths;

const found: string[] = [];
for (const server of Object.keys(servers) as ServerName[]) {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const files = git('ls-tree', '--name-only', release, `openapi/${server}/`).split('\n').filter(Boolean);
  for (const file of files) Object.assign(before, pathsOf(git('show', `${release}:./${file}`)));
  for (const group of committedGroups(server)) {
    Object.assign(after, pathsOf(readPart(server, group) ?? '{"paths":{}}'));
  }
  found.push(...findBreaking(before, after).map((line) => `${server} ${line}`));
}
if (git('ls-tree', '--name-only', release, 'openapi/envelope.generated.json').trim() !== '') {
  const before = JSON.parse(git('show', `${release}:./openapi/envelope.generated.json`)) as Record<
    string,
    unknown
  >;
  const after = JSON.parse(readFileSync(envelopeFile, 'utf8')) as Record<string, unknown>;
  found.push(...findBreakingEnvelope(before, after));
}
for (const line of found) process.stderr.write(`${line}\n`);
process.exit(found.length === 0 ? 0 : 1);
