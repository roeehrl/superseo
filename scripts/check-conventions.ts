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
  /** The files that do the thing for everyone else, or the pattern of their folder. */
  except?: readonly string[] | RegExp;
}

/** What a person sees: the apps, the engine that both share and the design kit. Not their tests. */
const frontEnd =
  /^(?:apps\/[^/]+\/(?:src|app)|packages\/(?:screens|ui)\/src)\/(?!(?:.*\/)?(?:test|testing)\/|.*\.test\.tsx?$|.*\/gallery\.tsx$).*\.tsx?$/;
/** The same without the kit, whose drawings are made of points and shapes. */
const pages =
  /^(?:apps\/[^/]+\/(?:src|app)|packages\/screens\/src)\/(?!(?:.*\/)?(?:test|testing)\/|.*\.test\.tsx?$).*\.tsx?$/;
/** What a piece of the kit, or a platform, shows or reads to a person. */
const said =
  'title|label|placeholder|alt|accessibilityLabel|accessibilityHint|aria-label|closeLabel|countLabel|stateLabel|eyebrow|lead|caption|hint|note|error|reason|sentence|detail|head';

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
  // The two apps and what they are made of: chapter 05 section 7, chapter 17 sections 3 and 5, chapter 26
  // section 3 check 2.
  {
    pattern: /['"`]#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})['"`]|\b(?:rgb|hsl)a?\(/i,
    why: 'a colour is a token of the theme: useTheme() of @superseo/ui',
    only: frontEnd,
    except: /^packages\/ui\/src\/tokens\//,
  },
  {
    pattern:
      /\b(?:margin|padding|border)(?:Left|Right)\w*\s*[:=]|\bborder(?:Top|Bottom)(?:Left|Right)Radius\b|\b(?:textAlign|float|clear)\s*:\s*['"](?:left|right)['"]/,
    why: 'layout uses start and end, so that a language from right to left works',
    only: frontEnd,
  },
  {
    pattern: /(?:^|[{,(])\s*(?:left|right)\s*:/,
    why: 'layout uses start and end, so that a language from right to left works',
    only: pages,
  },
  {
    pattern:
      /(?<![.\w])fetch\s*\(|\b(?:globalThis|window|self)\.fetch\b|\bnew\s+(?:\w+\.)?(?:EventSource|WebSocket|XMLHttpRequest)\b|\bsendBeacon\s*\(|['"]expo\/fetch['"]/,
    why: 'the API is called through @superseo/api-client, and any other address through packages/screens/src/platform',
    only: frontEnd,
    except: /^packages\/screens\/src\/platform\//,
  },
  {
    // The steps are those of packages/ui/src/tokens/space.ts, which says what 2, 6, 20 and 48 are for. A line that
    // gives way to a border is one point.
    pattern:
      /\b(?:gap|rowGap|columnGap|(?:padding|margin)(?:Top|Bottom|Start|End|Vertical|Horizontal|Inline|InlineStart|InlineEnd)?)(?:\s*[:=]\s*\{?|\s*:[^,;{}]*[?:]\s*)-?(?!(?:0|1|2|4|6|8|12|16|20|24|32|48)\b)\d/,
    why: 'a space is a step of the grid: packages/ui/src/tokens/space.ts',
    only: /^packages\/(?:screens|ui)\/src\/.*\.tsx?$/,
    except: /^packages\/ui\/src\/tokens\/|\/gallery\.tsx$/,
  },
  {
    pattern: /\b(?:fontSize|lineHeight)\s*[:=]\s*(?:\{?\s*|[^,;{}]*[?:]\s*)\d/,
    why: 'a size of text is a step of packages/ui/src/tokens/type.ts',
    only: /^packages\/(?:screens|ui)\/src\/.*\.tsx?$/,
    except: /^packages\/ui\/src\/tokens\/|\/gallery\.tsx$/,
  },
  {
    pattern: /['"]react-native-svg(?:\/[^'"]*)?['"]/,
    why: 'a drawing is a piece of @superseo/ui',
    only: pages,
  },
  {
    pattern: new RegExp(
      `^(?!\\s*(?:\\*|/[*/])).*(?<![\\w.-])(?:${said})(?:=(?:"[^"]*\\p{L}|'[^']*\\p{L}|\\{\\s*['"\`][^'"\`$]*\\p{L})|:\\s*['"]\\p{Lu}[^'"]*['"])`,
      'u',
    ),
    why: 'a text comes from the catalog in packages/i18n',
    only: /^(?:apps\/[^/]+\/(?:src|app)|packages\/(?:screens|ui)\/src)\/(?!(?:.*\/)?(?:test|testing)\/|.*\.test\.tsx$|.*\/gallery\.tsx$).*\.tsx$/,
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
    if (only && !only.test(name)) continue;
    if (except instanceof RegExp ? except.test(name) : except?.includes(name)) continue;
    text.split('\n').forEach((line, index) => {
      if (!pattern.test(line)) return;
      broken += 1;
      process.stderr.write(`${name}:${index + 1}: ${why}\n    ${line.trim()}\n`);
    });
  }
}
if (broken > 0) process.exitCode = 1;
