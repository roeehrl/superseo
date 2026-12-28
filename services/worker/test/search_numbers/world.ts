/**
 * What the tests of the search numbers share: one app and one worker, a provider that answers in the form of its
 * documentation, and a product whose source is read through it. The real adapters and the real host are between.
 */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { json } from '@superseo/db';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { connectProvider, createTestWorker, type TestWorker } from '../../src/testing.ts';

export const org_id = codonic.id;
export const hour = 3_600_000;
export const day = 24 * hour;

export interface Asked {
  readonly method: string;
  readonly url: URL;
  readonly body: Record<string, unknown>;
}
type Answered = {
  readonly json: unknown;
  readonly status?: number;
  readonly headers?: Record<string, string>;
};
export type Answers = (asked: Asked) => Answered | undefined;

const bodyOf = (init: RequestInit | undefined): Record<string, unknown> => {
  const [first] = [JSON.parse(typeof init?.body === 'string' ? init.body : '{}')].flat();
  return first as Record<string, unknown>;
};

export async function createWorld() {
  let answers: Answers = () => undefined;
  const asked: Asked[] = [];
  const outside: typeof fetch = async (input, init) => {
    const one = { method: init?.method ?? 'GET', url: new URL(String(input)), body: bodyOf(init) };
    asked.push(one);
    const answer = answers(one);
    if (answer === undefined) throw new Error(`Nobody answers ${one.method} ${one.url} ${init?.body ?? ''}`);
    return new Response(JSON.stringify(answer.json), {
      status: answer.status ?? 200,
      headers: { 'content-type': 'application/json; charset=utf-8', ...answer.headers },
    });
  };
  const app: TestApp = await createTestApp({ outside });
  const worker: TestWorker = await createTestWorker(app);
  const inOrg = <Row>(query: RawBuilder<Row>): Promise<Row[]> =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);

  return {
    app,
    worker,
    asked,
    inOrg,
    /** From now on. What was asked before is forgotten. */
    answer(next: Answers) {
      answers = next;
      asked.length = 0;
    },
    async source(made: {
      readonly source: string;
      readonly provider: ProviderKey;
      readonly credential: Record<string, string>;
      readonly target: string;
      readonly name?: string;
      readonly values?: object;
      readonly product_id?: string;
      readonly connection?: object;
    }) {
      const { source, provider, credential, target, values, connection } = made;
      const product_id =
        made.product_id ?? (await buildProduct(app.build, { org_id, name: made.name ?? 'Shape Pad' })).id;
      const connection_id = await connectProvider(app, {
        org_id,
        provider,
        credential,
        values: {
          granted_resources: json([{ ref: target, name: target, kind: 'site' }]) as never,
          selected_resources: [target],
          ...connection,
        },
      });
      const { id } = await buildMetricSource(app.build, {
        org_id,
        product_id,
        source,
        target,
        connection_id,
        ...values,
      });
      return { id, product_id, connection_id };
    },
    /** Puts the job in the queue as the sweep does, and runs what is due. Answers the ends of this kind. */
    async collect(kind: JobKind, id: string) {
      await worker.add(kind, { org_id, metric_source_id: id }, { key: `${kind}:${id}` });
      return (await worker.work()).filter((end) => end.kind === kind);
    },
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
    work: async (kind: JobKind) => (await worker.work()).filter((end) => end.kind === kind),
    runs: (id: string) =>
      inOrg(
        sql<Record<string, unknown>>`select * from collector_runs where metric_source_id = ${id}
          order by created_at, attempt`,
      ),
    /** The current values of a metric. */
    values: (product_id: string, metric: string) =>
      inOrg(sql<{
        day: string;
        value: string | null;
        withheld: boolean;
        provisional: boolean;
        dimensions: Record<string, string>;
        time_zone: string;
        source: string;
      }>`
        select s.day::text as day, s.value, s.withheld, s.provisional, s.dimensions, s.time_zone, s.source
        from metric_snapshots s where s.product_id = ${product_id} and s.metric_key = ${metric}
          and not exists (select from metric_snapshots n where n.supersedes = s.id)
        order by s.day, s.dimensions::text`),
    async count(
      table: 'metric_snapshots' | 'search_rows' | 'search_queries' | 'earned_links',
      product_id: string,
    ) {
      const [row] = await inOrg(
        sql<{ n: number }>`select count(*)::integer as n from ${sql.table(table)}
          where product_id = ${product_id}`,
      );
      return row?.n ?? 0;
    },
    /** Jobs that an earlier step left, and a connection that a refusal marked, are as new. */
    async reset() {
      await worker.pool.query('delete from graphile_worker._private_jobs');
      await inOrg(
        sql`update connections set state = 'healthy', last_error = null, state_reason = null
          where org_id = ${org_id} and state <> 'healthy'`,
      );
      app.clock.set('2027-01-12T09:00:00Z');
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;

/** A refusal and a limit in the form of Google's APIs. */
export const googleError = (status: number, code: string, message: string, reason?: string): Answered => ({
  status,
  json: {
    error: {
      code: status,
      message,
      status: code,
      errors: [{ message, domain: 'global', reason: reason ?? code }],
    },
  },
});
