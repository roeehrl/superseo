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
import { standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import { refusalReasons } from '@superseo/api-contract/primitives';
import { effects, neverReasons, releases } from '@superseo/api-contract/registry';
import { mainScreenManifest } from '@superseo/api-contract/screens';
import { describe, expect, test } from 'vitest';
import { problemsOf, readCatalogs, renderAll, screenNames, sharedPages } from '../scripts/files.ts';
import { areaFiles } from '../src/catalog/areas.generated.ts';
import { catalogProblems, catalogs, locales, type MessageKey, prefixOf, type WordKey } from '../src/index.ts';
import type { Message } from '../src/message.ts';
import { everyWordOf } from '../src/testing.ts';
import { keysIn, read, screensToBuild, sourceFiles } from './scan.ts';

const frontEnd: ReadonlySet<string> = new Set(['ui', 'answer', 'shell']);

/** Every word of a locale: those of every screen, and those of each one. */
const everyWord = Object.fromEntries(
  await Promise.all(locales.map(async ({ key }) => [key, await everyWordOf(key)] as const)),
);
const catalog: Readonly<Record<string, Message>> = everyWord.en ?? {};
const keys = Object.keys(catalog);
/** The words of the kit, of the answers and of the frame, which the screens and the engine draw with. */
const ofTheFrontEnd = new Set(
  readCatalogs()
    .filter(({ locale }) => locale === 'en')
    .flatMap(({ areas }) => areas.flatMap((area, index) => (frontEnd.has(area) ? [index] : [])))
    .flatMap((index) => Object.keys(areaFiles.en[index] ?? {})),
);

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
  standing_kind: standingKinds.map(({ key }) => key),
  showing: ['off', 'result', 'checkpoints', 'steps'],
  mode: ['simple', 'power'],
  theme: ['day', 'night'],
  refusal: refusalReasons,
  a_role: [...new Set([...mainRoles, ...adminRoles].map(({ key }) => key))],
  effect: effects,
  release: releases,
  never_reason: neverReasons,
  screen: [...new Set([...screenNames.main, ...screenNames.admin, ...sharedPages])],
  // The groups of the side menu: 18a section 2.1, and 18b section 5 for the admin app.
  menu: ['work', 'products', 'reach', 'measure', 'agents', 'setup', 'platform', 'intelligence', 'plumbing'],
  phone_tab: ['today', 'approvals', 'inbox', 'status'],
  // Why a page does not move, and the nine kinds of a mark (18b section 4.6).
  held: ['typing', 'dialog', 'unsaved', 'browser_session'],
  mark: ['pointer', 'outline', 'circle', 'highlight', 'underline', 'arrow', 'note', 'step', 'stroke'],
  // A number that is not there, and the windows that figures are for (18a sections 4 and 5).
  gap: ['not_connected', 'not_reported', 'not_in_yet', 'under'],
  window: ['28d', 'prev', '6w', '12w', 'dates', 'between'],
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
    const unused = keys.filter((key) => !built.has(key) && !literals.has(key));
    // A word that every screen can need may wait for its screen, and only until the last one is built.
    const waits = screensToBuild().length > 0;
    expect(unused.filter((key) => !(waits && ofTheFrontEnd.has(key)))).toEqual([]);
  });

  test('gives no key twice, and no area writes under the name of a screen', () => {
    const all = areaFiles.en.flatMap((file) => Object.keys(file));
    expect(all.filter((key, index) => all.indexOf(key) !== index)).toEqual([]);
    const prefixes = new Set<string>(Object.values(screenNames).flat().concat(sharedPages).map(prefixOf));
    expect(all.filter((key) => prefixes.has(familyOf(key)))).toEqual([]);
  });

  test('is the index of the files that are there', () => {
    const files = readCatalogs();
    expect(problemsOf(files)).toEqual([]);
    for (const [name, text] of Object.entries(renderAll(files))) {
      expect(read(`packages/i18n/src/catalog/${name}`), 'run: pnpm --filter @superseo/i18n generate').toBe(
        text,
      );
    }
  });

  test('names each item of the menu as the screen list does', () => {
    for (const { name, menu_path } of mainScreenManifest.screens) {
      const own = menu_path.at(-1);
      // A screen with no item of its own stands in the list under its id.
      if (own === undefined || own === name) continue;
      expect(catalog[`screen.${name}`], name).toBe(own);
    }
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
    expect(catalogProblems(catalog, everyWord[locale] ?? {})).toEqual([]);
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
    // @ts-expect-error nor one of a screen
    const none: WordKey = 'nowhere.title';
    expect([wrong in catalog, none in catalog]).toEqual([false, false]);
  });
});
