/** The route table of one server: every line of its registry with its contract and its handler. */
import { type AnyContract, operationMethod, operationPath, type Server } from '@superseo/api-contract/ops';
import { adminOperations, mainOperations, type OperationEntry } from '@superseo/api-contract/registry';
import type { AnyHandler, RouteGroup, Unbuilt } from '../declare.ts';

export interface Route {
  readonly entry: OperationEntry;
  readonly method: 'GET' | 'POST';
  readonly path: string;
}

export interface LoadedRoute extends Route {
  readonly contract: AnyContract;
  readonly handler: AnyHandler | Unbuilt;
}

export type GroupLoaders = Readonly<Record<string, () => Promise<{ default: RouteGroup }>>>;

export interface RouteTable {
  readonly server: Server;
  readonly routes: readonly Route[];
  /** Undefined for a name that this server does not have. */
  entry(operation: string): OperationEntry | undefined;
  /** Reads the files of the operation's group, once. */
  load(entry: OperationEntry): Promise<LoadedRoute>;
  /** Reads every group: a server does this before it listens, so that a broken file stops the start. */
  loadAll(): Promise<readonly LoadedRoute[]>;
}

const registries: Readonly<Record<Server, readonly OperationEntry[]>> = {
  main: mainOperations,
  admin: adminOperations,
};

export function createRouteTable(server: Server, loaders: GroupLoaders): RouteTable {
  const routes = registries[server].map(
    (entry): Route => ({ entry, method: operationMethod(entry.effect), path: operationPath(entry) }),
  );
  const byName = new Map(routes.map((route) => [route.entry.name, route]));
  const groups = new Map<string, Promise<RouteGroup>>();

  function group(name: string): Promise<RouteGroup> {
    let loading = groups.get(name);
    if (loading === undefined) {
      const loader = loaders[name];
      if (loader === undefined) throw new Error(`The ${server} server has no route file for ${name}`);
      loading = loader().then((module) => {
        if (module.default.server !== server || module.default.group !== name) {
          throw new Error(`The route file of ${server} ${name} declares ${module.default.group}`);
        }
        return module.default;
      });
      groups.set(name, loading);
    }
    return loading;
  }

  async function load(entry: OperationEntry): Promise<LoadedRoute> {
    const route = byName.get(entry.name);
    const { contracts, handlers } = await group(entry.group);
    const contract = contracts[entry.name];
    const handler = handlers[entry.name];
    if (route === undefined || contract === undefined || handler === undefined) {
      throw new Error(`${entry.name} is not declared in the route file of ${entry.group}`);
    }
    return { ...route, contract, handler };
  }

  return {
    server,
    routes,
    entry: (operation) => byName.get(operation)?.entry,
    load,
    loadAll: () => Promise.all(routes.map((route) => load(route.entry))),
  };
}
