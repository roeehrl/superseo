/**
 * How another engineer's part joins the two programs, without a shared file.
 *
 *   src/<folder>/port.ts     export default definePort(['release', 'autonomy'], (parts) => ({ release, autonomy }))
 *   src/<folder>/plugin.ts   export default definePlugin({ routes: ['sign_in'], register: async (app, api) => {} })
 *
 * The folder of each port is in `portFolders`. A plugin is found wherever src/<folder>/plugin.ts stands.
 */
import type { OtherRoute, otherRoutes, Server } from '@superseo/api-contract/ops';
import type { ApiCaller, PortName, Ports } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import type { ModelProvider } from '@superseo/llm';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Config } from '../config.ts';
import type { Log } from '../log.ts';
import type { Identify } from '../pipeline/identify.ts';
import type { RouteTable } from '../pipeline/routes.ts';
import type { Pipeline } from '../pipeline/run.ts';
import type { WholePorts } from '../ports.ts';

/** What a port is made from. The composition root makes these, and nothing else reads the environment. */
export interface Parts {
  readonly server: Server;
  readonly config: Config;
  /** As this server's role. */
  readonly database: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly log: Log;
  readonly fetch: typeof fetch;
  /** As `superseo_admin`, in the worker alone: what the platform itself spends at a model provider. */
  readonly platform?: Database;
  /** Model providers in the place of the real ones, for a test. */
  readonly providers?: readonly ModelProvider[];
  /** For addresses that somebody outside chose. Left out: the one that reaches public addresses only. */
  readonly outside?: typeof fetch;
  /** The other ports. Read one when it is used, not while the port is made. */
  readonly ports: Ports<Trx>;
}

/** The ports that src/adapters has are not here. */
export type JoinedPort = Exclude<PortName, 'jobs' | 'rates'>;

export const portFolders: Readonly<Record<JoinedPort, string>> = {
  release: 'domain/release',
  autonomy: 'domain/release',
  machines: 'domain/machines',
  secrets: 'domain/secrets',
  guardrails: 'domain/guardrails',
  model: 'domain/model',
  connectors: 'domain/connectors',
  browser: 'domain/browser',
  page: 'hub',
  files: 'files',
};

/** A port that another one needs while it is made: it is looked up at each use, in whatever order they come. */
export const laterPort = <Name extends PortName>(parts: Parts, name: Name): Ports<Trx>[Name] =>
  new Proxy({} as Ports<Trx>[Name] & object, {
    get(_, member) {
      const port = parts.ports[name];
      const value: unknown = Reflect.get(port, member);
      return typeof value === 'function' ? value.bind(port) : value;
    },
  });

export interface PortModule<Names extends JoinedPort = JoinedPort> {
  readonly names: readonly Names[];
  create(parts: Parts): Pick<Ports<Trx>, Names> | Promise<Pick<Ports<Trx>, Names>>;
}

export function definePort<const Names extends JoinedPort>(
  names: readonly Names[],
  create: (parts: Parts) => Pick<Ports<Trx>, Names> | Promise<Pick<Ports<Trx>, Names>>,
): PortModule<Names> {
  return { names, create };
}

/** What a plugin works with: the running server. */
export interface Api {
  readonly server: Server;
  readonly config: Config;
  readonly database: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly log: Log;
  readonly fetch: typeof fetch;
  readonly ports: WholePorts;
  readonly routes: RouteTable;
  /** Every operation a plugin runs goes through here. */
  readonly pipeline: Pipeline;
  /** Finds the caller of a session or of a token. */
  readonly identify: Identify;
}

export type OtherRouteKey = (typeof otherRoutes)[number]['key'];

export interface Plugin {
  /** The entries of `otherRoutes` of @superseo/api-contract/ops that it serves. */
  readonly routes: readonly OtherRouteKey[];
  /** Left out: each server that the entries name. */
  readonly servers?: readonly Server[];
  register(app: FastifyInstance, api: Api): Promise<void>;
}

export const definePlugin = (plugin: Plugin): Plugin => plugin;

export type { ApiCaller, OtherRoute };
