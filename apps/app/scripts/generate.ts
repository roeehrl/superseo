/** Writes the routes and the registry of the main app: `packages/screens/src/define/generate.ts` says how. */
import { fileURLToPath } from 'node:url';
import { mainOperations } from '@superseo/api-contract/registry';
import type { ScreenInfo } from '@superseo/screens/define';
import { type AppSource, pagesBefore, runGenerator } from '@superseo/screens/generate';
import { type ScreenShape, screens } from '../src/gui/screens.ts';

const list: readonly ScreenShape[] = screens;

export const source: AppSource = {
  server: 'main',
  folder: fileURLToPath(new URL('..', import.meta.url)),
  home: '/today',
  screens: [
    ...list.map(
      (screen): ScreenInfo => ({
        name: screen.name,
        group: screen.group,
        shell: screen.shell,
        frame: screen.frame,
        addresses: [screen.address, ...screen.otherAddresses],
        params: screen.params.map(({ note: _, twoDates, ...param }) => ({
          ...param,
          ...(twoDates === true ? { two_dates: true } : {}),
        })),
        role: screen.role,
        acts_as: screen.actsAs,
        power_mode: screen.powerMode,
        agent_may_show: screen.agentMayShow,
        registers_view: screen.shell !== 'phone' && screen.registersView !== false,
        agent_bar: screen.agentBar,
        marks: screen.marks,
        parent: screen.parent ?? null,
        tab: screen.tab ?? null,
        step: screen.step ?? null,
        mirrors: screen.mirrors ?? null,
      }),
    ),
    ...pagesBefore('main'),
  ],
  operations: mainOperations,
};

if (import.meta.main) process.exitCode = runGenerator(source, process.argv.slice(2));
