/**
 * Writes src/screens/main.generated.ts and src/screens/admin.generated.ts from the screen lists of the apps.
 * The lists are read by their path and not through the packages: the apps depend on this package, and it
 * does not depend on them.
 *
 *   pnpm --filter @superseo/api-contract generate
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  type AdminScreenEntry,
  adminMenuGroups,
  adminScreens,
  adminShellOperations,
} from '../../../apps/admin/src/gui/screens.ts';
import {
  pagesOutsideTheList,
  phoneTabs,
  productHeaderOperations,
  productTabs,
  type ScreenShape,
  screenStates,
  screens,
  shellOperations,
  sideMenu,
  tabRows,
} from '../../../apps/app/src/gui/screens.ts';
import type { ScreenManifest, ScreenManifestEntry, ScreenManifestParam } from '../src/screens/types.ts';

export type AppName = 'main' | 'admin';
export const appNames = ['main', 'admin'] as const satisfies readonly AppName[];

const output = (app: AppName) => new URL(`../src/screens/${app}.generated.ts`, import.meta.url);

type SourceParam = Omit<ScreenManifestParam, 'two_dates'> & { twoDates?: boolean };

/** Without the notes, which are for who builds the screen. */
function paramOf(param: SourceParam): ScreenManifestParam {
  const { name, type, values, required, twoDates } = param;
  return {
    name,
    in: param.in,
    type,
    ...(values && { values }),
    ...(param.default !== undefined && { default: param.default }),
    ...(twoDates && { two_dates: true }),
    ...(required && { required }),
  };
}

/** The menu, and then the row of tabs or the parent that leads to a screen. Chapter 18a section 2. */
function mainMenuPath(entry: ScreenShape): string[] {
  const all: readonly ScreenShape[] = screens;
  const phone = phoneTabs.find(({ id, screen }) => screen === entry.name || id === entry.tab);
  if (entry.shell === 'phone')
    return phone ? [phone.label, ...(phone.screen === entry.name ? [] : [entry.name])] : [];
  const tab = productTabs.find(({ screen }) => screen === entry.name);
  if (tab) return ['Products', tab.label];
  for (const { label, items } of sideMenu) {
    if (items.some(({ screen }) => screen === entry.name)) return [label, entry.name];
  }
  const row = Object.values(tabRows).find((names) => names.some((name) => name === entry.name));
  const parent = entry.parent ?? (row?.[0] === entry.name ? undefined : row?.[0]);
  const above = all.find(({ name }) => name === parent);
  return above ? [...mainMenuPath(above), entry.name] : [];
}

function mainManifest(): Omit<ScreenManifest, 'hash'> {
  const list: readonly ScreenShape[] = screens;
  return {
    screens: list.map((entry) => ({
      name: entry.name,
      sentence: entry.sentence,
      address: entry.address,
      other_addresses: entry.otherAddresses,
      menu_path: mainMenuPath(entry),
      params: entry.params.map(paramOf),
      role: entry.role,
      shell: entry.shell,
      power_mode: entry.powerMode,
      can_be_shown: entry.agentMayShow,
      marks: entry.marks,
      agent_bar: entry.agentBar,
      operations: productTabs.some(({ screen }) => screen === entry.name)
        ? [...new Set([...entry.operations, ...productHeaderOperations])]
        : entry.operations,
    })),
    shell_operations: shellOperations,
    pages_outside: pagesOutsideTheList.map(({ name }) => name),
    states: screenStates.map(({ name }) => name),
  };
}

const pattern = (path: string) => path.replace(/:(\w+)/g, '[$1]');

function adminManifest(): Omit<ScreenManifest, 'hash'> {
  const list: readonly AdminScreenEntry[] = adminScreens;
  const shown = list.flatMap(({ lowestRole, ...entry }): ScreenManifestEntry[] => {
    if (!entry.registersView) return [];
    if (lowestRole === null) throw new Error(`${entry.name} is shown to agents and names no role`);
    const group = adminMenuGroups.find(({ key }) => key === entry.nav?.group);
    return [
      {
        name: entry.name,
        sentence: entry.sentence,
        address: pattern(entry.path),
        other_addresses: entry.recordPath ? [pattern(entry.recordPath)] : [],
        menu_path:
          group && entry.nav ? [group.title, entry.nav.entry, ...(entry.nav.tab ? [entry.nav.tab] : [])] : [],
        params: entry.params.map(paramOf),
        role: lowestRole,
        shell: 'desktop',
        power_mode: false,
        can_be_shown: true,
        marks: entry.marks,
        agent_bar: entry.barWords,
        operations: entry.operations,
      },
    ];
  });
  return {
    screens: shown,
    shell_operations: adminShellOperations,
    pages_outside: list.filter(({ registersView }) => !registersView).map(({ name }) => name),
    states: screenStates.map(({ name }) => name),
  };
}

export function buildScreens(app: AppName): ScreenManifest {
  const manifest = app === 'main' ? mainManifest() : adminManifest();
  return { hash: createHash('sha256').update(JSON.stringify(manifest.screens)).digest('hex'), ...manifest };
}

/** The text of a generated file, as it should be on disk. */
export function renderScreens(app: AppName): string {
  const { hash, screens: list, shell_operations, pages_outside, states } = buildScreens(app);
  const role = app === 'main' ? 'MainScreenRole' : 'AdminScreenRole';
  const folder = app === 'main' ? 'app' : 'admin';
  return `// Generated from apps/${folder}/src/gui/screens.ts. Do not edit it by hand:
//   pnpm --filter @superseo/api-contract generate
import type { ${role}, ScreenManifest } from './types.ts';

export const ${app}ScreenManifest = {
  hash: ${JSON.stringify(hash)},
  screens: [
${list.map((entry) => `    ${JSON.stringify(entry)},\n`).join('')}  ],
  shell_operations: ${JSON.stringify(shell_operations)},
  pages_outside: ${JSON.stringify(pages_outside)},
  states: ${JSON.stringify(states)},
} as const satisfies ScreenManifest<${role}>;
`;
}

export const readCommittedScreens = (app: AppName): string => readFileSync(output(app), 'utf8');

if (import.meta.main) {
  for (const app of appNames) writeFileSync(output(app), renderScreens(app));
}
