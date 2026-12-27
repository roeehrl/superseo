/** What the tests of `source` share: the app with an open web that a test fills, and a supervisor of a product. */
import { codonic, createTestApp, type TestApp, type TestAppOptions } from '@superseo/api/testing';
import type { ApiCaller, PortCall } from '@superseo/api-contract/ports';
import { loadConnectors } from '@superseo/connectors';
import { json, type Trx } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildPlatformSetting } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import type { FetchedPage } from '../../../../src/domain/browser/fetcher.ts';
import { jobCall } from '../../../../src/hub/index.ts';
import { databaseCaller } from '../../../../src/pipeline/who.ts';

export interface OpenWeb {
  /** What each address answers. One that is not there answers 404. */
  readonly pages: Map<string, { readonly status?: number; readonly text?: string }>;
  readonly fetched: string[];
}

export interface SourceWorld {
  readonly app: TestApp;
  readonly outside: OpenWeb;
}

export async function createSourceWorld(options: TestAppOptions = {}): Promise<SourceWorld> {
  const outside: OpenWeb = { pages: new Map(), fetched: [] };
  const browser = {
    command: () => Promise.reject(new Error('No test of a source opens a browser')),
    fetch: async ({ url }: { url: string }): Promise<FetchedPage> => {
      outside.fetched.push(url);
      const { status = 200, text = '' } = outside.pages.get(url) ?? { status: 404 };
      return { url, status, content_type: 'text/plain', bytes: text.length, redirects: 0, text };
    },
    platform_hosts: ['superseo.example'],
  };
  return { app: await createTestApp({ ...options, ports: { ...options.ports, browser } }), outside };
}

type Machines = TestApp['main']['api']['ports']['machines'];

/** A call of the product's supervisor, as the worker makes it when a run of an Auditor ended. */
export function asSupervisor<Result>(
  { main, clock }: TestApp,
  productId: string,
  work: (call: PortCall<Trx>, machines: Machines) => Promise<Result>,
): Promise<Result> {
  const { api } = main;
  const caller = {
    kind: 'platform_agent',
    server: 'main',
    channel: 'agent',
    orgId: codonic.id,
    agentType: 'supervisor',
    runId: '00000000-0000-4000-8000-0000000000aa',
    productId,
    operations: [],
  } as unknown as ApiCaller;
  const { jobs, machines } = api.ports;
  const ids = { next: () => crypto.randomUUID() };
  return api.database.transaction(databaseCaller(caller, codonic.id), (trx) => {
    const call = jobCall({ trx, jobKind: 'run.step', orgId: codonic.id, clock, ids, jobs, server: 'main' });
    return work({ ...call, caller }, machines);
  });
}

/** An agent of a product whose list has an operation that no agent type has today. */
export async function agentWith(app: TestApp, productId: string, operation: string) {
  const run = await buildRun(app.build, { org_id: codonic.id, product_id: productId });
  return app.caller({
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId: codonic.id,
    agentType: 'supervisor',
    runId: run.id,
    productId,
    operations: new Set([operation]),
  });
}

/** A call of a job, as the worker makes it. */
export function asJob<Result>(
  { main, clock }: TestApp,
  jobKind:
    | 'send.pull_request'
    | 'send.release_draft'
    | 'send.labels'
    | 'send.indexnow'
    | 'placement.check_live',
  work: (call: PortCall<Trx> & { readonly orgId: string }, machines: Machines) => Promise<Result>,
): Promise<Result> {
  const { api } = main;
  const caller = { kind: 'job', server: 'main', channel: null, orgId: codonic.id, jobKind } as const;
  const { jobs, machines } = api.ports;
  const ids = { next: () => crypto.randomUUID() };
  return api.database.transaction(databaseCaller(caller, codonic.id), (trx) => {
    const call = jobCall({ trx, jobKind, orgId: codonic.id, clock, ids, jobs, server: 'main' });
    return work({ ...call, orgId: codonic.id }, machines);
  });
}

/** Changes rows past the policies, as another part of the platform would have left them. */
export const patch = (
  app: TestApp,
  table:
    | 'drafts'
    | 'draft_versions'
    | 'tasks'
    | 'placements'
    | 'facts'
    | 'product_sources'
    | 'guardrail_checks',
  id: string,
  values: Readonly<Record<string, unknown>>,
): Promise<unknown> =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table)
      .set(values as never)
      .where('id', '=', id)
      .execute(),
  );

const works = { state: 'works' };
export const capabilities = { 'pull_requests.write': works, 'releases.write': works, 'labels.write': works };

export interface TestRepository {
  readonly product_id: string;
  /** `owner/name`. */
  readonly repository: string;
  readonly source_id: string;
  readonly connection_id: string;
}

/** A product with a repository that the GitHub App may write on, in the folder `content`. */
export async function buildRepository(
  { build }: TestApp,
  given: {
    readonly product_id?: string;
    readonly source?: Partial<Parameters<typeof buildProductSource>[1]>;
    readonly connection?: Partial<Parameters<typeof buildConnection>[1]>;
  } = {},
): Promise<TestRepository> {
  const org_id = codonic.id;
  const product_id = given.product_id ?? (await buildProduct(build, { org_id })).id;
  const repository = `codonic/pad-${build.next()}`;
  const connection = await buildConnection(build, {
    org_id,
    state: 'healthy',
    credential_kind: 'app_installation',
    external_id: String(build.next()),
    can_write: true,
    capabilities,
    granted_resources: json([{ kind: 'repository', ref: repository, name: repository }]) as never,
    ...given.connection,
  });
  const source = await buildProductSource(build, {
    org_id,
    product_id,
    kind: 'repository',
    url: `https://github.com/${repository}`,
    repository,
    pr_paths: ['content'],
    ...given.source,
  });
  return { product_id, repository, source_id: source.id, connection_id: connection.id };
}

export const guideChange = {
  path: 'content/guide.md',
  before: 'Old\n',
  after: 'New\n',
  url: 'https://pad.dev/guide',
};

/** A draft that is ready to be a pull request on the repository, with its checks passed. */
export async function buildChange(
  app: TestApp,
  { product_id }: Pick<TestRepository, 'product_id'>,
  given: {
    readonly task_id?: string;
    readonly files?: readonly object[];
    readonly venue_id?: string;
    readonly title?: string;
    readonly fields?: object;
  } = {},
): Promise<{ draft_id: string; version_id: string; venue_id: string }> {
  const { build } = app;
  const venue_id = given.venue_id ?? (await buildVenue(build)).id;
  const { draft, version } = await buildDraft(build, {
    org_id: codonic.id,
    product_id,
    venue_id,
    body: 'Why the guide changes',
  });
  await patch(app, 'drafts', draft.id, {
    route: 'pull_request',
    title: given.title ?? 'Rewrite the guide',
    task_id: given.task_id ?? null,
    ...(given.fields === undefined ? {} : { fields: json(given.fields as never) }),
  });
  await patch(app, 'draft_versions', version.id, {
    change_set: json((given.files ?? [guideChange]) as never),
  });
  return { draft_id: draft.id, version_id: version.id, venue_id };
}

const adapter = {
  image: 'node:22',
  install: '',
  command: ['agent', '{instruction}'],
  key_variable: 'AGENT_API_KEY',
  key_of: 'Example',
};
/** The coding agents that the platform's team set up, in place of the starting three. */
export const buildTrialAgents = ({ build }: TestApp) =>
  buildPlatformSetting(build, {
    key: 'trial.agents',
    value: json([
      { ...adapter, key: 'claude-code', name: 'Claude Code', model: 'model-a', is_enabled: true },
      { ...adapter, key: 'cursor', name: 'Cursor', model: '', is_enabled: true },
      { ...adapter, key: 'codex', name: 'Codex', model: '', is_enabled: false },
    ]) as never,
  });

/** What a job would send is what the real adapter of the provider takes. */
export async function accepts(
  provider: 'github' | 'indexnow',
  write: { readonly method: string; readonly args: unknown } | undefined,
): Promise<void> {
  const connector = (await loadConnectors()).find((one) => one.provider === provider);
  const operation = connector?.writes?.[write?.method ?? ''];
  if (operation === undefined) throw new Error(`${provider} writes no ${write?.method}`);
  operation.args.parse(write?.args);
}
