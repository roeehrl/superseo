/** `show.while`, `show.result` and `show.link` of an answer, built in one place. Chapter 01 section 11. */
import type { OperationEntry } from '../registry/types.ts';
import {
  adminScreen,
  adminScreenManifest,
  isAdminScreen,
  isMainScreen,
  mainScreen,
  mainScreenManifest,
  type ScreenManifestEntry,
} from '../screens/index.ts';
import type { OperationContract, Server, ShowTarget } from './contract.ts';

export interface ShownScreen {
  screen: string;
  params: Record<string, string>;
}
export interface Shown {
  while?: ShownScreen;
  result?: ShownScreen;
  link?: string;
}

export function screenOf(server: Server, name: string): ScreenManifestEntry | undefined {
  if (server === 'main') return isMainScreen(name) ? mainScreen(name) : undefined;
  return isAdminScreen(name) ? adminScreen(name) : undefined;
}

const partsOf = (path: string) => path.split('/').filter((part) => part !== '');
const nameIn = (part: string) => /^\[(.+)\]$/.exec(part)?.[1];

/** The address of a screen, or undefined while a part of its path has no value. */
export function screenPath(
  server: Server,
  name: string,
  params: Readonly<Record<string, string>> = {},
): string | undefined {
  const screen = screenOf(server, name);
  if (screen === undefined) return undefined;
  const has = (key: string) => params[key] !== undefined && params[key] !== '';
  const pattern = [screen.address, ...screen.other_addresses]
    .filter((address) =>
      partsOf(address).every((part) => {
        const paramName = nameIn(part);
        return paramName === undefined || has(paramName);
      }),
    )
    .toSorted((one, other) => partsOf(other).length - partsOf(one).length)[0];
  if (pattern === undefined) return undefined;

  const inPath = new Set<string>();
  const filledParts = partsOf(pattern).map((part) => {
    const paramName = nameIn(part);
    if (paramName === undefined) return part;
    inPath.add(paramName);
    return encodeURIComponent(params[paramName] ?? '');
  });
  const path = `/${filledParts.join('/')}`;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (inPath.has(key) || value === '') continue;
    if (!screen.params.some((entry) => entry.name === key)) continue;
    query.set(key, value);
  }
  const text = query.toString();
  return text === '' ? path : `${path}?${text}`;
}

/**
 * What a `never` line names that is not in the screen list, because no agent may show it: the bare pages, the
 * bar that names the agent, and what is done with the `ops` tool. With its address, where it has one of its own.
 */
export const unlistedScreens: Readonly<Record<Server, Readonly<Record<string, string | null>>>> = {
  main: { SignIn: '/sign-in', OAuthApprove: null, AgentShowing: null },
  admin: { 'The `ops` tool': null, 'The admin approval page': null, 'The admin agent bar': null },
};

/**
 * The address of a screen when no value for its path is known: its own, or that of the nearest screen above
 * it. `/approvals/[id]` is then `/approvals`.
 */
export function nearestPath(server: Server, name: string): string | undefined {
  const screens: readonly ScreenManifestEntry[] =
    server === 'main' ? mainScreenManifest.screens : adminScreenManifest.screens;
  const unlisted = unlistedScreens[server][name];
  if (typeof unlisted === 'string') return unlisted;
  let address = screenOf(server, name)?.address ?? '';
  while (address !== '') {
    const at = address;
    if (!at.includes('[') && screens.some((screen) => screen.address === at)) return at;
    address = at.slice(0, at.lastIndexOf('/'));
  }
  return undefined;
}

const readFrom = (source: unknown, path: string): string | undefined => {
  let at: unknown = source;
  for (const part of path.split('.')) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return typeof at === 'string' || typeof at === 'number' || typeof at === 'boolean' ? String(at) : undefined;
};

function filled(
  target: ShowTarget<string>,
  input: unknown,
  data: unknown,
  more: Readonly<Record<string, string>>,
): ShownScreen {
  const params: Record<string, string> = {};
  for (const [name, from] of Object.entries(target.params ?? {})) {
    const value = from.startsWith('input.')
      ? readFrom(input, from.slice(6))
      : from.startsWith('data.')
        ? readFrom(data, from.slice(5))
        : from;
    if (value !== undefined) params[name] = value;
  }
  return { screen: target.screen, params: { ...params, ...more } };
}

/** `more` is what the handler added with `ctx.show(...)`. `origin` is the address of the app. */
export function shownFor(options: {
  server: Server;
  entry: OperationEntry;
  contract: Pick<OperationContract, 'show'>;
  origin: string;
  input: unknown;
  data: unknown;
  more?: Readonly<Record<string, string>>;
}): Shown | undefined {
  const { server, entry, contract, origin, input, data, more = {} } = options;
  const known = screenOf(server, entry.screen) !== undefined;
  const target = contract.show?.result ?? (known ? { screen: entry.screen } : undefined);
  if (target === undefined) return undefined;
  const result = filled(target, input, data, more);
  const path = screenPath(server, result.screen, result.params);
  return {
    ...(contract.show?.while === undefined ? {} : { while: filled(contract.show.while, input, data, more) }),
    result,
    ...(path === undefined ? {} : { link: new URL(path, origin).href }),
  };
}
