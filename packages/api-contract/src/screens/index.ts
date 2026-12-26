/**
 * The screen lists of both apps, generated from `apps/app/src/gui/screens.ts` and
 * `apps/admin/src/gui/screens.ts` by `pnpm --filter @superseo/api-contract generate`. The servers and the
 * tools read them here, so that neither depends on an app. Chapter 01 section 11.
 */
import { adminScreenManifest } from './admin.generated.ts';
import { mainScreenManifest } from './main.generated.ts';
import type { AdminScreenRole, MainScreenRole, ScreenManifestEntry } from './types.ts';

export { adminScreenManifest } from './admin.generated.ts';
export { mainScreenManifest } from './main.generated.ts';
export * from './types.ts';

export type MainScreenName = (typeof mainScreenManifest)['screens'][number]['name'];
export type AdminScreenName = (typeof adminScreenManifest)['screens'][number]['name'];

const mainByName = new Map<string, ScreenManifestEntry<MainScreenRole>>(
  mainScreenManifest.screens.map((screen) => [screen.name, screen]),
);
const adminByName = new Map<string, ScreenManifestEntry<AdminScreenRole>>(
  adminScreenManifest.screens.map((screen) => [screen.name, screen]),
);

export const isMainScreen = (name: string): name is MainScreenName => mainByName.has(name);
export const isAdminScreen = (name: string): name is AdminScreenName => adminByName.has(name);

export function mainScreen(name: MainScreenName): ScreenManifestEntry<MainScreenRole> {
  const screen = mainByName.get(name);
  if (screen === undefined) throw new Error(`Not in the screen list of the main app: ${name}`);
  return screen;
}

export function adminScreen(name: AdminScreenName): ScreenManifestEntry<AdminScreenRole> {
  const screen = adminByName.get(name);
  if (screen === undefined) throw new Error(`Not in the screen list of the admin app: ${name}`);
  return screen;
}
