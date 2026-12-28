/** Finds the parts that src/wiring/define.ts describes, by where their files stand. */
import { existsSync, globSync } from 'node:fs';
import { otherRoutes, type Server } from '@superseo/api-contract/ops';
import type { Ports } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Config } from '../config.ts';
import type { Log } from '../log.ts';
import { type JoinedPort, type Parts, type Plugin, type PortModule, portFolders } from './define.ts';
import { unbuiltPort } from './unbuilt.ts';

const source = new URL('../', import.meta.url);

/** Entries of `otherRoutes` that src/server serves itself. */
export const builtIn: readonly string[] = ['openapi', 'health', 'ready', 'version'];

const joined = Object.entries(portFolders) as [JoinedPort, string][];

/** The ports whose src/<folder>/port.ts is not there, with the file that is missing. */
export const missingPorts = (): { port: JoinedPort; file: string }[] =>
  joined
    .map(([port, folder]) => ({ port, file: `services/api/src/${folder}/port.ts` }))
    .filter(({ port }) => !existsSync(new URL(`${portFolders[port]}/port.ts`, source)));

/**
 * On a developer's machine a server starts without what nobody has built, and says so in its log and in its
 * answers. Every other release is whole or does not start.
 */
export const startsUnbuilt = (config: Pick<Config, 'values'>): boolean =>
  config.values.RELEASE === 'development';

/** Throws and names what nobody has built, or on a developer's machine writes it to the log and goes on. */
export function refuseUnbuilt(
  { config, log }: { readonly config: Pick<Config, 'values'>; readonly log: Log },
  program: string,
  what: string,
  names: readonly string[],
): void {
  if (names.length === 0) return;
  if (!startsUnbuilt(config)) {
    throw new Error(`${program} does not start: nobody has built ${what} ${names.join(', ')}`);
  }
  log.warn({ unbuilt: names }, `${program} starts although nobody has built ${what} of this list`);
}

/** `only` is for a test that wants some of the real ones beside its fakes. */
export async function loadPorts<Names extends JoinedPort = JoinedPort>(
  parts: Parts,
  only?: readonly Names[],
): Promise<Pick<Ports<Trx>, Names>> {
  const wanted = joined.filter(([port]) => only === undefined || (only as readonly string[]).includes(port));
  const missing = missingPorts().filter(({ port }) => wanted.some(([name]) => name === port));
  if (missing.length > 0 && !startsUnbuilt(parts.config)) {
    throw new Error(`The server has no ${missing.map(({ port, file }) => `${port} (${file})`).join(', ')}`);
  }
  const made: Partial<Record<JoinedPort, unknown>> = {};
  for (const { port, file } of missing) {
    parts.log.warn({ port, file }, 'The server starts without a port that nobody has built');
    made[port] = unbuiltPort(port, file);
  }
  const built = wanted.filter(([port]) => made[port] === undefined);
  for (const folder of new Set(built.map(([, name]) => name))) {
    const { default: module } = (await import(new URL(`${folder}/port.ts`, source).href)) as {
      default: PortModule;
    };
    Object.assign(made, await module.create(parts));
  }
  for (const [port, folder] of wanted) {
    if (made[port] === undefined) throw new Error(`services/api/src/${folder}/port.ts does not make ${port}`);
  }
  return Object.fromEntries(wanted.map(([port]) => [port, made[port]])) as unknown as Pick<Ports<Trx>, Names>;
}

export const pluginFiles = (): string[] =>
  globSync('**/plugin.ts', { cwd: source.pathname })
    .map((name) => name.replaceAll('\\', '/'))
    .sort();

/** The plugins of one server. */
export async function loadPlugins(server: Server): Promise<{ file: string; plugin: Plugin }[]> {
  const found: { file: string; plugin: Plugin }[] = [];
  for (const file of pluginFiles()) {
    const { default: plugin } = (await import(new URL(file, source).href)) as { default: Plugin };
    const servers =
      plugin.servers ??
      otherRoutes.filter((route) => plugin.routes.includes(route.key)).flatMap((route) => [...route.servers]);
    if (servers.includes(server)) found.push({ file, plugin });
  }
  return found;
}

/** The entries of `otherRoutes` of a server that nothing serves. */
export function unservedRoutes(server: Server, plugins: readonly { plugin: Plugin }[]): string[] {
  const served = new Set([...builtIn, ...plugins.flatMap(({ plugin }) => [...plugin.routes])]);
  return otherRoutes
    .filter((route) => (route.servers as readonly Server[]).includes(server) && !served.has(route.key))
    .map((route) => route.key);
}
