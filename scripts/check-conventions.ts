/**
 * The rules of CLAUDE.md that the linter cannot see. Reads every .ts, .tsx and .sql file of apps, packages
 * and services, or of the paths it is given, and lists each line that breaks one.
 *
 *   node scripts/check-conventions.ts [path ...]
 */
import { globSync, readFileSync, statSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Rule {
  pattern: RegExp;
  why: string;
  /** Which files it holds for. All, when it is left out. */
  only?: RegExp;
  /** The files that do the thing for everyone else. */
  except?: readonly string[];
}

const rules: readonly Rule[] = [
  {
    pattern: /\bDate\.now\(\)|\bnew Date\(\)/,
    why: 'read the time from the Clock that is passed in',
    only: /\.tsx?$/,
    except: ['packages/api-contract/src/primitives/clock.ts', 'services/db/src/testing/template.ts'],
  },
  {
    pattern: /(?<![.\w])(?:now|clock_timestamp|statement_timestamp)\(\)|\bcurrent_timestamp\b/i,
    why: 'use app.now()',
    only: /migrations\/.*\.sql$/,
  },
  {
    pattern: /\bset_config\(|\bset (?:local )?app\./i,
    why: 'the caller is set by the database factory alone',
    except: ['services/db/src/caller.ts'],
  },
  {
    pattern: /\bsetTimeout\(|\btimers\/promises\b/,
    why: 'wait on the Clock that is passed in. A test does not sleep: it moves its clock',
    only: /\.tsx?$/,
    except: ['packages/api-contract/src/primitives/clock.ts'],
  },
  {
    pattern: /\b(?:TODO|FIXME|XXX|HACK)\b|\bnot (?:yet )?implemented\b/i,
    why: 'finish it: nothing is left for later',
  },
];

const root = fileURLToPath(new URL('..', import.meta.url));
const skipped =
  /(?:^|\/)(?:node_modules|dist|build|\.expo|fixtures|recordings)(?:\/|$)|^packages\/testing\/site\/|\.generated\.ts$/;
const given = process.argv.slice(2).filter((word) => word !== '--');

const files = (given.length > 0 ? given : ['apps', 'packages', 'services'].map((name) => `${root}${name}`))
  .flatMap((path) => {
    const found = statSync(path, { throwIfNoEntry: false });
    if (found === undefined) return [];
    if (found.isFile()) return [path];
    return globSync('**/*.{ts,tsx,sql}', { cwd: path, exclude: (name) => skipped.test(name) }).map(
      (name) => `${path}/${name}`,
    );
  })
  .filter((path) => !skipped.test(relative(root, path)));

let broken = 0;
for (const path of files) {
  const name = relative(root, path);
  const text = readFileSync(path, 'utf8');
  for (const { pattern, why, only, except } of rules) {
    if ((only && !only.test(name)) || except?.includes(name)) continue;
    text.split('\n').forEach((line, index) => {
      if (!pattern.test(line)) return;
      broken += 1;
      process.stderr.write(`${name}:${index + 1}: ${why}\n    ${line.trim()}\n`);
    });
  }
}
if (broken > 0) process.exitCode = 1;
