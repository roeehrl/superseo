/** A product with its sources, an account that is signed in at a console, and what the tests look at. */
import { codonic, type TestApp } from '@superseo/api/testing';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import type { JobEnd } from '../../src/runner.ts';
import { scriptBrowser, type TestWorker } from '../../src/testing.ts';

export const org_id = codonic.id;
export type Row = Record<string, unknown>;
export const hour = 3_600_000;
export const day = 24 * hour;

export const query = <Found = Row>(app: TestApp, asked: RawBuilder<Found>): Promise<Found[]> =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);

/** The clock of the database is that of the program, so a product was registered where the clock stood. */
export const product = (app: TestApp, values: { state?: string; created_at?: Date } = {}) =>
  buildProduct(app.build, { org_id, state: 'planned', ...values } as never);

export const source = (app: TestApp, product_id: string, values: Row) =>
  buildProductSource(app.build, { org_id, product_id, ...values } as never);

export const scriptModels = (app: TestApp, task: string, output: unknown) => {
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.script(task, { output });
  }
};

/** Whether a signed-in session may run in the cloud. It is off where nobody turned it on. */
export async function letCloudSignIn(app: TestApp, is_on: boolean) {
  await query(app, sql`delete from feature_switches where key = 'cloud_signed_in' and org_id = ${org_id}`);
  if (is_on) {
    await app.build.row('feature_switches', { key: 'cloud_signed_in', org_id, is_on, reason: 'A test' });
  }
}

/** An account that is signed in at the hosts of a console, and the source that reads its screens. */
export async function signedIn(app: TestApp, product_id: string, hosts: readonly string[]) {
  await letCloudSignIn(app, true);
  const venue = await buildVenue(app.build, {
    network: `console-${app.build.next()}`,
    name: 'A console',
    url: `https://${hosts[0]}/`,
    hosts: [...hosts],
    browser_rule: JSON.stringify({ hosts: [], max_pages_a_minute: 60 }),
  } as never);
  const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
  await buildBrowserProfile(app.build, {
    org_id,
    account_id: account.id,
    state: 'ready',
    signed_in_origins: hosts.map((host) => `https://${host}`),
  });
  const from = await buildMetricSource(app.build, {
    org_id,
    product_id,
    source: 'console_screen',
    target: `console ${app.build.next()}`,
    settings: JSON.stringify({ account_id: account.id }),
  } as never);
  return { account_id: account.id, metric_source_id: from.id };
}

/** A scripted browser whose pictures are of the kind that the broker takes. */
export function browserOf(app: TestApp, answers: Parameters<typeof scriptBrowser>[1]) {
  const { browser } = app.fakes;
  const set = browser.answer;
  browser.answer = (answer) =>
    set((asked) =>
      asked.command === 'frame'
        ? { ...(answer(asked) as Row), content_type: 'image/jpeg', base64: '/9j/4AAQ' }
        : answer(asked),
    );
  try {
    return scriptBrowser(app, answers);
  } finally {
    browser.answer = set;
  }
}

export const emptyQueue = (worker: TestWorker) =>
  worker.pool.query('delete from graphile_worker._private_jobs');
export const tasksOf = (app: TestApp, product_id: string) =>
  query(app, sql<Row>`select * from tasks where product_id = ${product_id} order by created_at, id`);
export const runsOf = (app: TestApp, product_id: string, type: string) =>
  query(
    app,
    sql<Row>`select * from runs where product_id = ${product_id} and agent_type = ${type}
      order by created_at, id`,
  );
export const briefOf = async (app: TestApp, run_id: unknown): Promise<Row> => {
  const [row] = await query(
    app,
    sql<{ brief: Row }>`select content -> 'request' -> 'brief' as brief from run_content
      where run_id = ${run_id} and kind = 'job' and step_id is null limit 1`,
  );
  return row?.brief ?? {};
};

/**
 * Works the queue until nothing comes back within `mostMs`. An account has one live session, so the broker ends
 * what closes before it starts what waits.
 */
export async function workThrough(
  app: TestApp,
  worker: TestWorker,
  browser: Pick<ReturnType<typeof scriptBrowser>, 'turn'>,
  mostMs = 15 * 60_000,
): Promise<JobEnd[]> {
  const ends: JobEnd[] = [];
  for (let round = 0; round < 120; round += 1) {
    const now = await worker.work();
    ends.push(...now);
    await query(
      app,
      sql`update browser_sessions set state = ends_as, ended_at = app.now() where state = 'closing'`,
    );
    await browser.turn();
    // The turns of a supervisor go on by themselves, and nothing here waits for one.
    const queued = (await worker.queued()).filter(
      ({ kind, attempts }) => attempts === 0 && kind !== 'run.trigger',
    );
    const next = Math.min(...queued.map(({ run_at }) => run_at.getTime() - app.clock.now().getTime()));
    if (next > mostMs) return ends;
    app.clock.advance(Math.max(next, 0));
  }
  throw new Error('The jobs come back without an end');
}
