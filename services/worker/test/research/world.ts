/**
 * What the tests of the research jobs share: one app and one worker, pages that the scripted fetcher gives, a web
 * search that finds what the test says, and what the Researcher says in each round.
 */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { refuse } from '@superseo/api-contract/ops';
import { type JsonValue, json } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { createTestWorker, scriptBrowser, type TestWorker, webPage } from '../../src/testing.ts';

export const minute = 60_000;
export const day = 24 * 60 * minute;
export const stored = (value: unknown) => json(value as JsonValue) as never;

interface Result {
  readonly url: string;
  readonly title?: string;
  readonly extract?: string;
}
type SearchAnswer = readonly Result[] | Error;
interface ReadRequest {
  readonly provider: string;
  readonly connection_id: string | null;
  readonly method: string;
  readonly args: { readonly query: string; readonly limit: number };
  readonly keep_raw?: boolean;
}
type Script = Parameters<TestApp['fakes']['providers']['anthropic']['script']>[1];

export const noWords = {
  title: null,
  summary: null,
  statement: null,
  works_when: null,
  fails_when: null,
  mechanism: null,
  effective_on: null,
  confidence: null,
};

let places = 0;

/** `outside`: the search goes through the real host and its adapter, and this answers for the instance. */
export async function createWorld({ outside }: { readonly outside?: typeof fetch } = {}) {
  let search: SearchAnswer = [];
  const searched: { orgId: string | null; request: ReadRequest }[] = [];
  // The search alone is asked of a provider here. Its adapter and the host have tests of their own.
  const read = async (orgId: string | null, request: ReadRequest) => {
    searched.push({ orgId, request });
    if (search instanceof Error) throw search;
    const results = search.map(({ url, title = 'A page', extract = '' }) => ({ url, title, extract }));
    return { answer: { results }, raw: null, cost_micros: 5_000 };
  };
  const app: TestApp = await createTestApp(
    outside === undefined ? { ports: { connectors: { host: { read } } as never } } : { outside },
  );
  const worker: TestWorker = await createTestWorker(app);
  const browser = scriptBrowser(app, () => ({ title: 'A page', tree: 'document "A page"' }));
  const rows = <Row>(query: RawBuilder<Row>): Promise<Row[]> =>
    app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => (await query.execute(trx)).rows);
  const providers = [app.fakes.providers.anthropic, app.fakes.providers.gemini];
  const script = (task: string, ...answers: [Script, ...Script[]]) => {
    for (const one of providers) one.script(task, ...answers);
  };

  return {
    app,
    worker,
    browser,
    searched,
    rows,
    script,
    fail: (
      task: string,
      ...how: Parameters<typeof app.fakes.providers.anthropic.fail> extends [string, ...infer Rest]
        ? Rest
        : never
    ) => {
      for (const one of providers) one.fail(task, ...how);
    },
    asked: (task: string) => providers.flatMap((one) => one.asked(task)),
    /** The text of each request of a task, with the instructions. */
    told: (task: string) =>
      providers.flatMap((one) => one.asked(task).map((request) => JSON.stringify(request))),
    /** What each search answers from now on. */
    finds(next: SearchAnswer) {
      search = next;
    },
    /** What the Researcher says in each round. The last round is its answer to every later one. */
    rounds(
      ...said: Partial<{ searches: string[]; open: string[]; passages: unknown[]; is_done: boolean }>[]
    ) {
      const [first, ...rest] = said.map((one) => ({
        output: { searches: [], open: [], passages: [], is_done: false, ...one },
      }));
      script('researcher.search', first ?? { output: null }, ...rest);
    },
    reports: (...outputs: unknown[]) => {
      const [first, ...rest] = outputs.map((output) => ({ output }));
      script('researcher.report', first ?? { output: null }, ...rest);
    },
    /** A site that no other test has. */
    site() {
      places += 1;
      const origin = `https://place-${places}.example`;
      const at = (path: string) => `${origin}${path}`;
      return {
        host: `place-${places}.example`,
        at,
        serve: (path: string, text: string, more: object = {}) =>
          browser.serve(at(path), webPage(at(path), text, more)),
        gone: (path: string) => browser.serve(at(path), webPage(at(path), 'Not found', { status: 404 })),
        down: (path: string) => browser.serve(at(path), refuse.state('out of reach', 'No answer.')),
      };
    },
    /** Works the queue while the clock moves on for whoever waits on it. */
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
    /** Hands the worker what an operation queued last of this kind, as the queue of a server does. */
    async handOver(kind: JobKind) {
      const queued = app.fakes.jobs.of(kind).at(-1);
      if (queued === undefined) throw new Error(`Nobody queued ${kind}`);
      await worker.add(kind, queued.payload as Record<string, unknown>);
    },
    /** Lets the next job have the number of an earlier one: a job whose worker went away before it said its end. */
    async again(jobId: string | undefined) {
      await worker.pool.query(
        `select setval(pg_get_serial_sequence('graphile_worker._private_jobs', 'id'), $1::bigint, false)`,
        [jobId],
      );
    },
    /** Every event of a record, with whose it is: null for the platform's. */
    events: (id: string) =>
      rows(sql<{ name: string; org_id: string | null }>`
        select name, org_id from events where record_id = ${id} order by at, number`),
    async reset() {
      await worker.pool.query('delete from graphile_worker._private_jobs');
      for (const one of providers) one.reset();
      search = [];
      searched.length = 0;
      app.clock.set('2027-01-12T09:00:00Z');
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
