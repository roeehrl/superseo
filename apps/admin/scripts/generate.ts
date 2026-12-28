/** Writes the routes and the registry of the admin app: `packages/screens/src/define/generate.ts` says how. */
import { fileURLToPath } from 'node:url';
import { adminOperations } from '@superseo/api-contract/registry';
import type { ScreenInfo } from '@superseo/screens/define';
import { type AppSource, pagesBefore, runGenerator } from '@superseo/screens/generate';
import { type AdminScreenEntry, adminScreens } from '../src/gui/screens.ts';

const list: readonly AdminScreenEntry[] = adminScreens;

/** The list writes a part that changes as `:org`, and the router as `[org]`. */
const pattern = (path: string) => path.replace(/:(\w+)/g, '[$1]');
const groupOf = ({ mockup }: AdminScreenEntry) => mockup?.split('/').at(-2) ?? 'admin';

export const source: AppSource = {
  server: 'admin',
  folder: fileURLToPath(new URL('..', import.meta.url)),
  home: '/operations',
  screens: [
    ...list
      .filter(({ servedBy, registersView }) => servedBy === 'app' && registersView)
      .map(
        (screen): ScreenInfo => ({
          name: screen.name,
          group: groupOf(screen),
          shell: 'desktop',
          frame: 'admin',
          addresses: [screen.path, ...(screen.recordPath === undefined ? [] : [screen.recordPath])].map(
            pattern,
          ),
          params: screen.params.map(({ note: _, about: __, ...param }) => param),
          role: screen.lowestRole ?? 'anyone',
          acts_as: null,
          power_mode: false,
          agent_may_show: true,
          registers_view: screen.registersView,
          agent_bar: screen.barWords,
          marks: screen.marks,
          parent: null,
          tab: screen.nav?.tab ?? null,
          step: null,
          mirrors: null,
        }),
      ),
    ...pagesBefore('admin'),
  ],
  operations: adminOperations,
};

if (import.meta.main) process.exitCode = runGenerator(source, process.argv.slice(2));
