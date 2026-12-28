/**
 * A repository of Codonic at GitHub, and what GitHub answers about it. The real adapter runs over the recordings of
 * `packages/connectors/test/github.recordings.ts`: an address answers what was put there, as often as it is asked.
 */
import { generateKeyPairSync } from 'node:crypto';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import type { Exchange } from '@superseo/connectors';
import { json } from '@superseo/db';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import {
  communityQuery,
  countsQuery,
  discussionsQuery,
} from '../../../../packages/connectors/src/providers/github/queries.ts';
import * as github from '../../../../packages/connectors/test/github.recordings.ts';
import { capabilities } from '../../../api/test/routes/main/source/world.ts';
import { asJob } from '../../src/api.ts';
import { type AnyJob, defineJob, later } from '../../src/define.ts';
import { builtKinds } from '../../src/registry.ts';
import { connectProvider, createTestWorker, type TestWorker } from '../../src/testing.ts';

export { github };
export const { api, asked, at, call, got, missing, pad, page } = github;
export const org_id = codonic.id;
export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
export type Row = Record<string, unknown>;

export const releasesUrl = `${at}/releases?per_page=100`;
const names = { owner: 'codonic', name: 'pad' };

const token = {
  ...github.token,
  response: {
    ...github.token.response,
    json: { ...(github.token.response.json as object), expires_at: '2027-06-01T09:00:00Z' },
  },
};

interface Asked {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

export interface FakeGitHub {
  readonly fetch: typeof fetch;
  /** From now on these addresses answer this. One that answered something else answers this instead. */
  put(...exchanges: readonly Exchange[]): void;
  /** Everything but the sign-in is gone. */
  reset(): void;
  readonly asked: Asked[];
  /** What was asked for at an address, by a part of it. */
  askedFor(words: string): Asked[];
}

/** Without its encoding, and with what is asked for in one order. */
function plain(url: string): string {
  const [path = '', words = ''] = decodeURIComponent(url).split('?');
  return words === '' ? path : `${path}?${words.split('&').sort().join('&')}`;
}
/** A question in GraphQL is known by its words and what it asks about. */
function keyOf({ method, url, body }: Asked): string {
  const { query, variables } = (body ?? {}) as { query?: string; variables?: unknown };
  return query === undefined
    ? `${method} ${plain(url)}`
    : `${method} ${plain(url)} ${query} ${JSON.stringify(variables)}`;
}

function createGitHub(): FakeGitHub {
  const answers = new Map<string, Exchange>();
  const asked: Asked[] = [];
  const put = (...exchanges: readonly Exchange[]) => {
    for (const exchange of exchanges) {
      const { method, url, body } = exchange.request;
      answers.set(keyOf({ method, url, body }), exchange);
    }
  };
  put(token);
  return {
    asked,
    put,
    askedFor: (words) => asked.filter(({ url }) => plain(url).includes(words)),
    reset() {
      answers.clear();
      asked.length = 0;
      put(token);
    },
    async fetch(input, init) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const sent = init?.body;
      const text = sent == null ? '' : typeof sent === 'string' ? sent : await new Response(sent).text();
      const one = { method: init?.method ?? 'GET', url, body: text === '' ? null : JSON.parse(text) };
      asked.push(one);
      const found = answers.get(keyOf(one));
      if (found === undefined) {
        return Response.json(
          { message: 'Not Found', documentation_url: 'https://docs.github.com' },
          { status: 404 },
        );
      }
      const {
        status,
        headers,
        json: answer,
        text: words,
      } = found.response as {
        status: number;
        headers: Record<string, string>;
        json?: unknown;
        text?: string;
      };
      const isEmpty = status === 204 || status === 304;
      return new Response(isEmpty ? null : (words ?? JSON.stringify(answer)), { status, headers });
    },
  };
}

export const webhookSecret = 'the-secret-of-the-notices';
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

const credential = {
  client_id: 'Iv23liExample',
  client_secret: 'the-secret-of-the-app',
  slug: 'superseo-example',
  private_key: privateKey,
};

/** The App with the secret that signs its notices. */
export const setWebhookSecret = ({ app }: Pick<World, 'app'>): Promise<unknown> => {
  const { database, ids, ports } = app.admin.api;
  return asJob(
    { database, clock: app.clock, ids, jobs: ports.jobs },
    { server: 'admin', orgId: null, jobKind: 'connection.health_check' },
    (call) =>
      ports.secrets.setPlatformSecret(
        call,
        { table: 'provider_apps', key: 'github' },
        JSON.stringify({ ...credential, webhook_secret: webhookSecret }),
      ),
  );
};

export interface World {
  readonly app: TestApp;
  readonly worker: TestWorker;
  readonly github: FakeGitHub;
  readonly connection_id: string;
  query<Found = Row>(asked: RawBuilder<unknown>): Promise<Found[]>;
  find(table: string, id: string): Promise<Row>;
  close(): Promise<void>;
}

/**
 * The jobs that these tests work, with the timers. What they queue for others stays in the queue with its key and its
 * payload, whether that kind has a file or not: what it does is tested where it is.
 */
const works: ReadonlySet<string> = new Set([
  'send.release_draft',
  'send.labels',
  'collect.github_repository',
  'collect.github_activity',
  'collect.community_profile',
  'collect.security_scorecard',
  'collect.list_pull_request',
  'sweep.timers',
]);
export const left = builtKinds()
  .filter((kind) => !works.has(kind))
  .map((kind) =>
    defineJob({
      kind,
      payload: z.unknown(),
      run: async ({ clock }) => later(new Date(clock.now().getTime() + 365 * day), 'It is left in the queue'),
    }),
  );

/** `jobs`: in place of those with a file. Left out: every kind is worked. */
export async function openWorld(
  options: Parameters<typeof createTestApp>[0] = {},
  jobs: readonly AnyJob[] = [],
): Promise<World> {
  const fake = createGitHub();
  const app = await createTestApp({ ...options, outside: fake.fetch });
  const worker = await createTestWorker(app, { jobs });
  const connection_id = await connectProvider(app, {
    org_id,
    provider: 'github',
    credential: { installation_id: '4711' },
    app: credential,
    values: {
      external_id: '4711',
      external_name: 'codonic',
      scopes: github.scopes,
      capabilities,
      granted_resources: json([{ ref: pad, name: pad, kind: 'repository' }]) as never,
      selected_resources: [pad],
    },
  });
  const query = <Found = Row>(asked: RawBuilder<unknown>) =>
    app.owner.transaction(
      { kind: 'job', app: 'app' },
      async (trx) => (await asked.execute(trx)).rows as Found[],
    );
  return {
    app,
    worker,
    github: fake,
    connection_id,
    query,
    find: async (table, id) => (await app.find(table as 'tasks', id)) as Row,
    async close() {
      await worker.close();
      await app.close();
    },
  };
}

/** Before each test: nothing waits, the connection works, and GitHub knows nothing. */
export async function freshWorld({ worker, github: fake, query }: World): Promise<void> {
  fake.reset();
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await query(sql`update connections set last_error = null, state = 'healthy', state_reason = null,
    first_refused_at = null where provider = 'github'`);
  await query(
    sql`update product_sources set removed_at = app.now() where org_id = ${org_id} and kind = 'repository' and removed_at is null`,
  );
}

/** A product whose repository is the one of the recordings. */
export async function productOf({ app }: World, values: object = {}) {
  const product = await buildProduct(app.build, { org_id, state: 'planned', ...values });
  const source = await buildProductSource(app.build, {
    org_id,
    product_id: product.id,
    kind: 'repository',
    url: page,
    repository: pad,
    pr_paths: ['content'],
  });
  return { product_id: product.id, source_id: source.id };
}

/** Runs the queue and answers how the jobs of one kind ended. */
export const work = async ({ worker }: World, kind: string) =>
  (await worker.work()).filter((end) => end.kind === kind);

/** The same where GitHub is down: the adapter tries again after a second and after four, on the clock of the test. */
export async function workThrough(world: World, kind: string) {
  const { clock } = world.app;
  let isOver = false;
  const ends = work(world, kind).finally(() => {
    isOver = true;
  });
  let asked = -1;
  let still = 0;
  while (!isOver) {
    await new Promise((resolve) => setImmediate(resolve));
    still = asked === world.github.asked.length ? still + 1 : 0;
    asked = world.github.asked.length;
    if (still >= 200 && clock.waiting > 0) {
      still = 0;
      await clock.advance(1_000);
    }
  }
  return ends;
}

export const snapshots = (world: World, product_id: string, metric: string) =>
  world.query<{ day: string; value: number; dimensions: Row }>(sql`
    select day::text as day, value::int as value, dimensions from metric_snapshots s
    where product_id = ${product_id} and metric_key = ${metric}
      and not exists (select from metric_snapshots n where n.supersedes = s.id)
    order by day, dimensions::text`);

export const eventsOf = async ({ app }: World, record_id: string): Promise<string[]> =>
  (await app.events()).filter((event) => JSON.stringify(event).includes(record_id)).map(({ name }) => name);

// ------------------------------------------------------------------------------------------ what GitHub answers

export const facts = (more: object = {}) => [
  got(at, github.facts),
  asked(countsQuery, names, { repository: { ...github.counts, ...more } }),
];
export const issuesSince = (since: string, issues: readonly object[]) =>
  got(`${at}/issues?state=all&since=${since}&sort=updated&direction=asc&per_page=100`, issues);
export const discussions = (...nodes: readonly object[]) =>
  asked(
    discussionsQuery,
    { ...names, after: null },
    { repository: { discussions: { nodes, pageInfo: github.lastPage } } },
  );
export const releases = (...found: readonly object[]) => got(releasesUrl, found);
export const byAuthor = (author: string, ...found: readonly object[]) =>
  got(`${at}/issues?creator=${author}&state=all&sort=created&direction=desc&per_page=100`, found);

/** An issue or a pull request with all that was said on it, on this repository or on a list. */
export function whole(
  number: number,
  issue: object,
  {
    comments = [],
    reviews,
    lines = [],
    on = at,
  }: {
    comments?: readonly object[];
    reviews?: readonly object[];
    /** What a review says at the lines of the code. */
    lines?: readonly object[];
    on?: string;
  } = {},
) {
  return [
    got(`${on}/issues/${number}`, issue),
    got(`${on}/issues/${number}/comments?per_page=100`, comments),
    ...(reviews === undefined
      ? []
      : [
          got(`${on}/pulls/${number}/reviews?per_page=100`, reviews),
          got(`${on}/pulls/${number}/comments?per_page=100`, lines),
        ]),
  ];
}
export const profile = (files: object, more: object = {}) => [
  got(`${at}/community/profile`, {
    health_percentage: 71,
    description: null,
    documentation: null,
    files: {
      code_of_conduct: null,
      code_of_conduct_file: null,
      contributing: null,
      issue_template: null,
      pull_request_template: null,
      license: null,
      readme: null,
      ...files,
    },
    updated_at: '2027-01-02T08:00:00Z',
  }),
  asked(communityQuery, names, {
    repository: { isSecurityPolicyEnabled: false, securityPolicyUrl: null, issueTemplates: [], ...more },
  }),
];
/** The ways in which an answer is none. */
export const broken = (url: string, status: number, headers: Record<string, string> = {}) =>
  call('GET', url, null, { message: 'No' }, status, headers);

/** A second repository of the organization, which the connection reads too. Its address, and what it answers. */
export const pen = 'codonic/pen';
const penAt = `${api}/repos/${pen}`;
export const penFacts = (stars: number, forks: number, ...found: readonly object[]) => [
  got(penAt, { ...github.facts, full_name: pen, stargazers_count: stars, forks_count: forks }),
  asked(
    countsQuery,
    { owner: 'codonic', name: 'pen' },
    { repository: { ...github.counts, stargazerCount: stars, forkCount: forks } },
  ),
  got(`${penAt}/releases?per_page=100`, found),
  got(`${penAt}/stargazers/history?per_page=30`, []),
];
export async function readsPen(world: World, product_id: string) {
  await world.query(sql`update connections set selected_resources = ${[pad, pen]},
    granted_resources = ${JSON.stringify([pad, pen].map((name) => ({ ref: name, name, kind: 'repository' })))}::jsonb
    where id = ${world.connection_id}`);
  return buildProductSource(world.app.build, {
    org_id,
    product_id,
    kind: 'repository',
    url: `https://github.com/${pen}`,
    repository: pen,
  });
}
