/**
 * What the folder of the catalogs says: which files each locale has. No file is listed by hand (05 section 7:
 * a language is one new folder and its line in src/locales.ts).
 *
 *   src/catalog/<locale>/<area>.ts                  words of every screen, loaded at the start
 *   src/catalog/<locale>/screens/main/<Name>.ts     words of one screen of the main app, loaded with it
 *   src/catalog/<locale>/screens/admin/<Name>.ts    the same for the admin app
 */
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { adminScreenManifest, mainScreenManifest } from '@superseo/api-contract/screens';
import { locales } from '../src/locales.ts';

export const catalogFolder = new URL('../src/catalog/', import.meta.url);

export const apps = ['main', 'admin'] as const;
export type App = (typeof apps)[number];

/** The names that a file of words can have: the screens of the list, and the pages outside it. */
export const screenNames: Readonly<Record<App, readonly string[]>> = {
  main: [...mainScreenManifest.screens.map(({ name }) => name), ...mainScreenManifest.pages_outside],
  admin: adminScreenManifest.screens.map(({ name }) => name),
};
/** Pages that both apps have. Their words are written once, in the folder of the main app. */
export const sharedPages: readonly string[] = adminScreenManifest.pages_outside;

export interface LocaleFiles {
  readonly locale: string;
  readonly areas: readonly string[];
  readonly screens: Readonly<Record<App, readonly string[]>>;
}

const sortedNames = (folder: URL): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter(
          (entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.includes('.generated.'),
        )
        .map((entry) => entry.name.slice(0, -'.ts'.length))
        .sort()
    : [];

export function readCatalogs(root: URL = catalogFolder): LocaleFiles[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name: locale }) => ({
      locale,
      areas: sortedNames(new URL(`${locale}/`, root)),
      screens: {
        main: sortedNames(new URL(`${locale}/screens/main/`, root)),
        admin: sortedNames(new URL(`${locale}/screens/admin/`, root)),
      },
    }))
    .sort((one, other) => (one.locale < other.locale ? -1 : 1));
}

/** What is wrong with the files, in words that say what to do. */
export function problemsOf(files: readonly LocaleFiles[], root: URL = catalogFolder): string[] {
  const problems: string[] = [];
  const known = new Set<string>(locales.map(({ key }) => key));
  for (const { locale } of files) {
    if (!known.has(locale)) problems.push(`${locale}: has a folder and no line in src/locales.ts`);
  }
  for (const key of known) {
    if (!files.some(({ locale }) => locale === key))
      problems.push(`${key}: has a line in src/locales.ts and no folder`);
  }
  for (const { locale, areas, screens } of files) {
    for (const area of areas) {
      const text = readFileSync(new URL(`${locale}/${area}.ts`, root), 'utf8');
      if (!new RegExp(`export const ${area} = `).test(text)) {
        problems.push(`${locale}/${area}.ts: has to export the const ${area}`);
      }
    }
    for (const app of apps) {
      for (const name of screens[app]) {
        const file = `${locale}/screens/${app}/${name}.ts`;
        if (!screenNames[app].includes(name))
          problems.push(`${file}: the ${app} app has no screen of that name`);
        const text = readFileSync(new URL(file, root), 'utf8');
        if (!new RegExp(`export default screenWords\\(\\s*'${name}'`).test(text)) {
          problems.push(`${file}: has to begin with export default screenWords('${name}', {`);
        }
      }
    }
  }
  return problems;
}

const head = `// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
`;

const lines = (items: readonly string[]) => items.map((item) => `${item}\n`).join('');

function renderAreas(files: readonly LocaleFiles[]): string {
  const imports = files.flatMap(({ locale, areas }) =>
    areas.map((area) => `import { ${area} as ${locale}_${area} } from './${locale}/${area}.ts';`),
  );
  return `${head}${lines(imports)}
/** The files of each locale. A test looks through them for a key that two files give. */
export const areaFiles = {
${lines(files.map(({ locale, areas }) => `  ${locale}: [${areas.map((area) => `${locale}_${area}`).join(', ')}],`))}} as const;

${lines(files.map(({ locale, areas }) => `const ${locale} = { ${areas.map((area) => `...${locale}_${area}`).join(', ')} } as const;`))}
export const areas = { ${files.map(({ locale }) => locale).join(', ')} } as const;
`;
}

function renderScreens(app: App, files: readonly LocaleFiles[]): string {
  const filesOf = ({ locale, screens }: LocaleFiles) => {
    const own = screens[app].map((name) => [name, `./${locale}/screens/${app}/${name}.ts`] as const);
    const lent =
      app === 'main'
        ? []
        : screens.main
            .filter((name) => sharedPages.includes(name))
            .map((name) => [name, `./${locale}/screens/main/${name}.ts`] as const);
    return [...own, ...lent].sort(([one], [other]) => (one < other ? -1 : 1));
  };
  return `${head}import type { ScreenFiles } from '../screen-files.ts';

export const ${app}Files: ScreenFiles = {
${lines(
  files.map((locale) =>
    filesOf(locale).length === 0
      ? `  ${locale.locale}: {},`
      : `  ${locale.locale}: {\n${lines(filesOf(locale).map(([name, path]) => `    ${name}: () => import('${path}'),`))}  },`,
  ),
)}};
`;
}

/** The keys of the screens, by the first catalog. A type, so that no app carries the words of the other. */
function renderKeys(files: readonly LocaleFiles[]): string {
  const english = files.find(({ locale }) => locale === 'en');
  const all = apps.flatMap((app) =>
    (english?.screens[app] ?? []).map((name) => ({ name, path: `./en/screens/${app}/${name}.ts` })),
  );
  const types = all.map(({ name, path }) => `type ${name} = typeof import('${path}').default;`);
  const parents = all.length === 0 ? '' : ` extends ${all.map(({ name }) => name).join(', ')}`;
  return `${head}${lines(types)}
export interface ScreenCatalog${parents} {}
`;
}

/** Every generated file with its text: a pure function of the folder. */
export function renderAll(files: readonly LocaleFiles[]): Record<string, string> {
  return {
    'areas.generated.ts': renderAreas(files),
    'main.generated.ts': renderScreens('main', files),
    'admin.generated.ts': renderScreens('admin', files),
    'keys.generated.ts': renderKeys(files),
  };
}

/** Whole or not at all: several people run it at the same time, and a reader never meets half a file. */
export function writeWhole(file: URL, text: string): void {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  const beside = new URL(`${file.href}.${process.pid}.tmp`);
  try {
    writeFileSync(beside, text);
    renameSync(beside, file);
  } catch (error) {
    rmSync(beside, { force: true });
    throw error;
  }
}
