/**
 * What the tests of the jobs about the product's own site share: one app and one worker, a site whose pages the
 * scripted fetcher gives, and providers that answer in the form of their documentation.
 */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { createTestWorker, scriptBrowser, type TestWorker, webPage } from '../../src/testing.ts';

export const org_id = codonic.id;
export const minute = 60_000;
export const day = 24 * 60 * minute;
export const googleKey = 'marker-google-key-000333';

export interface Asked {
  readonly method: string;
  readonly url: URL;
  readonly body: Record<string, unknown>;
}
export interface Answered {
  readonly json?: unknown;
  readonly status?: number;
  readonly headers?: Record<string, string>;
}
export type Answers = (asked: Asked) => Answered | undefined;

let places = 0;

export async function createWorld(options: Parameters<typeof createTestWorker>[1] = {}) {
  let answers: Answers = () => undefined;
  const asked: Asked[] = [];
  const outside: typeof fetch = async (input, init) => {
    const body = typeof init?.body === 'string' && init.body !== '' ? JSON.parse(init.body) : {};
    const one = { method: init?.method ?? 'GET', url: new URL(String(input)), body };
    asked.push(one);
    const answer = answers(one);
    if (answer === undefined) throw new Error(`Nobody answers ${one.method} ${one.url}`);
    return new Response(answer.json === undefined ? '' : JSON.stringify(answer.json), {
      status: answer.status ?? 200,
      headers: { 'content-type': 'application/json; charset=utf-8', ...answer.headers },
    });
  };
  const app: TestApp = await createTestApp({ outside });
  const worker: TestWorker = await createTestWorker(app, options);
  const browser = scriptBrowser(app, () => ({ title: 'A page', tree: 'document "A page"' }));
  const inOrg = <Row>(query: RawBuilder<Row>): Promise<Row[]> =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);

  return {
    app,
    worker,
    browser,
    asked,
    inOrg,
    /** From now on. What was asked before is forgotten. */
    answer(next: Answers) {
      answers = next;
      asked.length = 0;
    },
    /** The platform's own key at Google, as the staff types it. */
    async googleApp() {
      const [row] = await inOrg(
        sql<{ id: string }>`select id from provider_apps where provider = 'google' and host = ''`,
      );
      await app.staff.owner.ok('connector.key_set', {
        connector_id: row?.id ?? '',
        credential: { client_id: 'made-up-client', client_secret: 'made-up-secret', api_key: googleKey },
      });
    },
    /** A product with a site of its own, or one more site of a product, at a host that no other test has. */
    async site({ product_id: of, ...values }: { product_id?: string } = {}) {
      places += 1;
      const origin = `https://site-${places}.example`;
      const product_id = of ?? (await buildProduct(app.build, { org_id, name: `Site ${places}` })).id;
      const { id: source_id } = await buildProductSource(app.build, {
        org_id,
        product_id,
        kind: 'site',
        url: `${origin}/`,
        ...values,
      });
      return {
        origin,
        product_id,
        source_id,
        at: (path: string) => `${origin}${path}`,
        serve: (path: string, text: string, more: object = {}) =>
          browser.serve(`${origin}${path}`, webPage(`${origin}${path}`, text, more)),
        gone: (path: string, status = 404) =>
          browser.serve(`${origin}${path}`, webPage(`${origin}${path}`, 'Not found', { status })),
        down: (path: string) =>
          browser.serve(`${origin}${path}`, refuse.state('out of reach', 'The site did not answer.')),
      };
    },
    async source(
      product_id: string,
      source: string,
      provider: ProviderKey,
      target: string,
      values: object = {},
    ) {
      const made = await buildMetricSource(app.build, {
        org_id,
        product_id,
        source,
        target,
        connection_id: null,
        ...values,
      });
      return { id: made.id, provider };
    },
    /** Puts the job in the queue and runs what is due. Answers the ends of this kind. */
    async run(kind: JobKind, payload: Record<string, unknown>) {
      await worker.add(kind, payload, { key: `${kind}:${JSON.stringify(payload)}` });
      return (await worker.work()).filter((end) => end.kind === kind);
    },
    work: async (kind: JobKind) => (await worker.work()).filter((end) => end.kind === kind),
    /** Moves the clock on while the work waits on it, as for the pause before an adapter tries again. */
    async drive<Result>(work: Promise<Result>): Promise<Result> {
      let isOver = false;
      const ends = work.finally(() => {
        isOver = true;
      });
      ends.catch(() => {});
      while (!isOver) {
        if (app.clock.waiting > 0) await app.clock.advance(1_000);
        await new Promise((resolve) => setImmediate(resolve));
      }
      return ends;
    },
    values: (product_id: string, metric: string) =>
      inOrg(sql<{
        day: string;
        value: string | null;
        withheld: boolean;
        dimensions: Record<string, string>;
        source: string;
      }>`
        select s.day::text as day, s.value, s.withheld, s.dimensions, s.source
        from metric_snapshots s where s.product_id = ${product_id} and s.metric_key = ${metric}
          and not exists (select from metric_snapshots n where n.supersedes = s.id)
        order by s.dimensions::text, s.day`),
    async reset() {
      await worker.pool.query('delete from graphile_worker._private_jobs');
      app.clock.set('2027-01-12T09:00:00Z');
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
