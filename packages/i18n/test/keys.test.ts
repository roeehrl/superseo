/** No key that code uses is missing, and no key of the catalog is there for nothing. */
import { adminRoles, loginLevels, mainRoles } from '@superseo/api-contract/manifest/access';
import {
  guardrailChecks,
  observabilityLevels,
  postingRoutes,
  textTiers,
} from '@superseo/api-contract/manifest/guardrails';
import { machinesOfWork } from '@superseo/api-contract/manifest/machines/index.a';
import { machinesB } from '@superseo/api-contract/manifest/machines/index.b';
import { recordMachines } from '@superseo/api-contract/manifest/machines/index.c';
import { noticeRules, unnamedNotices, urgencyTimings } from '@superseo/api-contract/manifest/notices';
import { describe, expect, test } from 'vitest';
import { enFiles } from '../src/catalog/en/index.ts';
import { catalogProblems, catalogs, locales, type MessageKey } from '../src/index.ts';
import { keysIn, read, sourceFiles } from './scan.ts';

const catalog: Readonly<Record<string, unknown>> = catalogs.en;
const keys = Object.keys(catalog);

const machines = [...Object.values(machinesOfWork), ...machinesB, ...Object.values(recordMachines)];
const machineName = (machine: { table: string; state_column: string | null }) =>
  machine.table === 'tasks' && machine.state_column !== 'state' ? 'tasks.gates' : machine.table;

/**
 * The families of keys that code builds from a value: each holds exactly the values of the list that fixes it.
 */
const families: Readonly<Record<string, readonly string[]>> = {
  role: mainRoles.map(({ key }) => key),
  staff_role: adminRoles.map(({ key }) => key),
  level: loginLevels.map(({ key }) => key),
  urgency: urgencyTimings.map(({ key }) => key),
  text_tier: textTiers.map(({ key }) => key),
  route: postingRoutes.map(({ key }) => key),
  check: guardrailChecks.map(({ key }) => key),
  observability: observabilityLevels.map(({ key }) => key),
  // The closed lists of `mail_threads.reply_kind`, `gui_prefs.showing_level` and `gui_prefs.mode`.
  reply_kind: ['interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office'],
  showing: ['off', 'result', 'checkpoints', 'steps'],
  mode: ['simple', 'power'],
  state: machines.flatMap((machine) => machine.states.map((state) => `${machineName(machine)}.${state.key}`)),
};
const noticeKeys = [...noticeRules, ...unnamedNotices].flatMap((rule) => Object.values(rule.wording));
const built = new Set([
  ...noticeKeys,
  ...Object.entries(families).flatMap(([family, names]) => names.map((name) => `${family}.${name}`)),
]);
const familyOf = (key: string) => key.slice(0, key.indexOf('.'));

const uses = sourceFiles().map((path) => ({ path, ...keysIn(path, read(path)) }));

describe('the catalog', () => {
  test('has every key of each family that code builds, and no other in it', () => {
    const inFamilies = keys.filter((key) => familyOf(key) in families || familyOf(key) === 'notice');
    expect([...inFamilies].sort()).toEqual([...built].sort());
  });

  test('has every key that code asks for', () => {
    const missing = uses.flatMap(({ path, asked }) =>
      asked.filter((key) => !(key in catalog)).map((key) => `${path}: ${key}`),
    );
    expect(missing).toEqual([]);
  });

  test('has no key that nobody uses', () => {
    const literals = new Set(uses.flatMap((use) => use.literals));
    expect(keys.filter((key) => !built.has(key) && !literals.has(key))).toEqual([]);
  });

  test('gives no key twice', () => {
    const all = enFiles.flatMap((file) => Object.keys(file));
    expect(all.filter((key, index) => all.indexOf(key) !== index)).toEqual([]);
  });

  test('says what the manifests say where they give a name', () => {
    const named: [string, string][] = [
      ...textTiers.map((tier): [string, string] => [`text_tier.${tier.key}`, tier.name]),
      ...postingRoutes.map((route): [string, string] => [`route.${route.key}`, route.name]),
      ...guardrailChecks.map((check): [string, string] => [`check.${check.key}`, check.name]),
      ...observabilityLevels.map((level): [string, string] => [`observability.${level.key}`, level.name]),
      ...urgencyTimings.map((entry): [string, string] => [`urgency.${entry.key}`, entry.chip]),
    ];
    expect(named.filter(([key, name]) => catalog[key] !== name)).toEqual([]);
  });

  test.each(locales.map(({ key }) => key))('of %s lacks nothing', (locale) => {
    expect(catalogProblems(catalogs.en, catalogs[locale])).toEqual([]);
  });

  test('a locale that lacks a key, or asks for other values, is found', () => {
    const first = { a: 'One {x}', b: { one: '{count} day', other: '{count} days' }, c: 'C' };
    expect(catalogProblems(first, { a: 'Een {y}', b: { other: '{count}' }, d: 'D' })).toEqual([
      'a: has places for {y}, and needs {x}',
      'c: missing',
      'd: unknown',
    ]);
  });
});

describe('the scan', () => {
  test('finds a key that is asked for and is not there', () => {
    const file =
      "import { createTranslator } from '@superseo/i18n';\nt('no.such_key'); translate('en', 'also.none');";
    const { asked } = keysIn('apps/app/src/a.ts', file);
    expect(asked).toEqual(['no.such_key', 'also.none']);
    expect(asked.filter((key) => !(key in catalog))).toHaveLength(2);
  });

  test('leaves alone a function of that name in a file that does not translate', () => {
    expect(keysIn('apps/app/src/a.ts', "t('anything')").asked).toEqual([]);
  });

  test('keys are typed, so that a wrong one does not compile', () => {
    // @ts-expect-error there is no such key
    const wrong: MessageKey = 'role.nobody';
    expect(wrong in catalog).toBe(false);
  });
});
