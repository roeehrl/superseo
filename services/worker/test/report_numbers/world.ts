/**
 * What the tests of the store reports, the package counts and the site logs share: one app and one worker with the
 * real adapters and the real host, and an outside that answers in the form of each provider's documentation.
 */
import { generateKeyPairSync } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { type Credential, readRaw } from '@superseo/connectors';
import { json } from '@superseo/db';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct } from '@superseo/testing/builders/product';
import { type RawBuilder, sql } from 'kysely';
import { expect } from 'vitest';
import { z } from 'zod';
import { defineJob } from '../../src/define.ts';
import { connectProvider, createTestWorker, type TestWorker } from '../../src/testing.ts';

export const org_id = codonic.id;
export const hour = 3_600_000;
export const day = 24 * hour;

export interface Asked {
  readonly method: string;
  readonly url: URL;
  readonly body: Record<string, unknown>;
}
export interface Answered {
  readonly json?: unknown;
  readonly bytes?: Uint8Array;
  readonly status?: number;
  readonly headers?: Record<string, string>;
}
export type Answers = (asked: Asked) => Answered | undefined;

const bodyOf = (init: RequestInit | undefined): Record<string, unknown> => {
  if (typeof init?.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return Object.fromEntries(new URLSearchParams(init.body));
  }
};

interface MadeSource {
  readonly source: string;
  readonly target: string;
  readonly provider?: ProviderKey;
  readonly credential?: Credential;
  /** The name of what is read, as the provider gave it with the connection. */
  readonly resource?: string;
  readonly product_id?: string;
  readonly connection?: object;
  readonly values?: object;
}

/** A refusal queues the check of its connection, which asks the provider other things and is no matter of these tests. */
const check = defineJob({
  kind: 'connection.health_check',
  payload: z.looseObject({}),
  run: async () => undefined,
});

export async function createWorld() {
  let answers: Answers = () => undefined;
  const asked: Asked[] = [];
  const outside: typeof fetch = async (input, init) => {
    const one = { method: init?.method ?? 'GET', url: new URL(String(input)), body: bodyOf(init) };
    asked.push(one);
    const answer = answers(one);
    if (answer === undefined) throw new Error(`Nobody answers ${one.method} ${one.url} ${init?.body ?? ''}`);
    const { status = 200, headers, bytes } = answer;
    return new Response(bytes === undefined ? JSON.stringify(answer.json) : Buffer.from(bytes), {
      status,
      headers: {
        'content-type': bytes === undefined ? 'application/json; charset=utf-8' : 'application/octet-stream',
        ...headers,
      },
    });
  };
  const app: TestApp = await createTestApp({ outside });
  const logged: Record<string, unknown>[] = [];
  const note = (first: unknown) => {
    if (typeof first === 'object' && first !== null) logged.push(first as Record<string, unknown>);
  };
  const log = { debug: note, info: note, warn: note, error: note };
  const worker: TestWorker = await createTestWorker(app, { log: log as never, jobs: [check] });
  const inOrg = <Row>(query: RawBuilder<Row>): Promise<Row[]> =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await query.execute(trx)).rows);

  // The platform's own application at Google, whose secret is set in the admin app.
  const [google] = await inOrg(
    sql<{ id: string }>`select id from provider_apps where provider = 'google' and host = ''`,
  );
  await app.staff.owner.ok('connector.key_set', {
    connector_id: google?.id ?? '',
    credential: { client_id: 'client-1.apps.googleusercontent.com', client_secret: 'marker-secret-1' },
  });

  const world = {
    app,
    worker,
    asked,
    inOrg,
    alerts: () => logged.flatMap(({ alert }) => (typeof alert === 'string' ? [alert] : [])),
    /** From now on. What was asked before is forgotten. */
    answer(next: Answers) {
      answers = next;
      asked.length = 0;
    },
    async source(made: MadeSource) {
      const { source, provider, credential, target, values, connection } = made;
      const product_id = made.product_id ?? (await buildProduct(app.build, { org_id, name: 'Shape Pad' })).id;
      const connection_id =
        provider === undefined
          ? null
          : await connectProvider(app, {
              org_id,
              provider,
              credential: credential ?? {},
              values: {
                granted_resources: json([
                  { ref: target, name: made.resource ?? target, kind: 'app' },
                ]) as never,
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
    /** Runs what is due, and lets the time go that an adapter waits for. Answers the ends of this kind. */
    async work(kind: JobKind) {
      let isOver = false;
      const work = worker.work().finally(() => {
        isOver = true;
      });
      work.catch(() => {});
      while (!isOver) {
        if (app.clock.waiting > 0) await app.clock.advance(1_000);
        await new Promise((resolve) => setImmediate(resolve));
      }
      return (await work).filter((end) => end.kind === kind);
    },
    /** Puts the job in the queue as the sweep does, and runs it. */
    async collect(kind: JobKind, id: string) {
      await worker.add(kind, { org_id, metric_source_id: id }, { key: `${kind}:${id}` });
      return world.work(kind);
    },
    /** A person asks for it, and the worker takes over the run that waits. */
    async asPerson(kind: JobKind, id: string) {
      await app.as.admin.ok('metric.collect', { metric_source_id: id });
      const queued = app.fakes.jobs.of(kind).at(-1)?.payload as { metric_source_id?: string } | undefined;
      if (queued?.metric_source_id !== id) throw new Error('The operation queued no job for this source');
      return world.collect(kind, id);
    },
    gaps: (product_id: string) =>
      inOrg(
        sql<Record<string, string>>`select subject, starts_on::text as starts_on, ends_on::text as ends_on
          from annotations where product_id = ${product_id} and kind = 'gap' order by starts_on`,
      ),
    runs: (id: string) =>
      inOrg(
        sql<Record<string, unknown>>`select state, error, rows_read, covered_from::text as covered_from,
            covered_to::text as covered_to, raw_file_key
          from collector_runs where metric_source_id = ${id} order by created_at, attempt`,
      ),
    /** The text of every file that was kept, unpacked. */
    everyFile: () =>
      [...app.fakes.files.kept.values()]
        .map(({ body }) => (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString())
        .join('\n'),
    raw: (key: string) => readRaw(app.fakes.ports.files, key),
    async settings(id: string): Promise<Record<string, unknown>> {
      const [row] = await inOrg(
        sql<{ settings: Record<string, unknown> }>`select settings from metric_sources where id = ${id}`,
      );
      return row?.settings ?? {};
    },
    /** The current values of a metric: `[day, the split, value]`, where a withheld value is words. */
    async values(product_id: string, metric: string) {
      const rows = await inOrg(sql<{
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
        order by s.day, s.dimensions::text`);
      return rows.map(({ day, value, withheld, provisional, dimensions, time_zone, source }) => {
        const [[, subject = ''] = [], ...split] = Object.entries(dimensions).sort(([a], [b]) => {
          const isSubject = (name: string) => ['app', 'item', 'zone', 'package'].includes(name);
          return Number(isSubject(b)) - Number(isSubject(a));
        });
        const by = split.map(([name, one]) => `${name}=${one}`).join(' ');
        return {
          day,
          by,
          subject,
          value: withheld ? 'withheld' : Number(value),
          provisional,
          time_zone,
          source,
        };
      });
    },
    /** The values of one day, by their split. */
    async on(product_id: string, metric: string, of: string): Promise<Record<string, number | string>> {
      const rows = (await world.values(product_id, metric)).filter(({ day }) => day === of);
      return Object.fromEntries(rows.map(({ by, value }) => [by === '' ? 'total' : by, value]));
    },
    async count(table: 'metric_snapshots' | 'audit_findings', product_id: string) {
      const [row] = await inOrg(
        sql<{ n: number }>`select count(*)::integer as n from ${sql.table(table)}
          where product_id = ${product_id}`,
      );
      return row?.n ?? 0;
    },
    /** The site of a product, whose address says which hits of a zone are its own. */
    site: (product_id: string, url: string) =>
      inOrg(
        sql`insert into product_sources (org_id, product_id, kind, url)
          values (${org_id}, ${product_id}, 'site', ${url})`,
      ),
    /** The Planners that were started on a product, with the findings of their briefs. */
    planners: async (product_id: string) =>
      (
        await inOrg(
          sql<{ id: string; findings: { what: string }[] | null }>`
            select r.id, c.content -> 'request' -> 'brief' -> 'findings' as findings
            from runs r join run_content c on c.run_id = r.id and c.kind = 'job' and c.content ? 'request'
            where r.product_id = ${product_id} and r.agent_type = 'planner' order by r.created_at, r.id`,
        )
      ).map(({ id, findings }) => ({ id, findings: (findings ?? []).map(({ what }) => what) })),
    findings: (product_id: string) =>
      inOrg(
        sql<Record<string, unknown>>`select "check", result, severity, state, evidence ->> 'what' as what,
            evidence ->> 'address' as address
          from audit_findings where product_id = ${product_id} order by "check"`,
      ),
    tasks: (id: string) =>
      inOrg(
        sql<{ kind: string; state: string; title: string; reason: string }>`
          select kind, state, title, reason from tasks where record_id = ${id} order by created_at`,
      ),
    /** A credential that is refused is no matter of another try, and the second refusal ends the connection. */
    async isRefused(kind: JobKind, id: string, connection_id: string | null) {
      expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
      expect((await world.runs(id)).at(-1)).toMatchObject({ state: 'failed', error: expect.any(String) });
      await app.clock.advance(day);
      expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
      expect(await world.connection(connection_id)).toBe('lost');
    },
    async connection(id: string | null): Promise<string | undefined> {
      const [row] = await inOrg(sql<{ state: string }>`select state from connections where id = ${id}`);
      return row?.state;
    },
    /** A connection whose last call failed is as after a good check, which would ask the provider other things. */
    mend: () =>
      inOrg(
        sql`update connections set state = 'healthy', last_error = null, state_reason = null
          where org_id = ${org_id}`,
      ),
    /** Jobs that an earlier step left are gone. */
    async clear() {
      await worker.pool.query('delete from graphile_worker._private_jobs');
      await world.mend();
      logged.length = 0;
    },
    /** For the next test, whose connections are new: a pause of one that is there ends by the clock. */
    async reset() {
      await world.clear();
      await inOrg(sql`update metric_sources set is_on = false, next_run_at = null where org_id = ${org_id}`);
      await inOrg(
        sql`update product_sources set removed_at = ${app.clock.now()} where org_id = ${org_id} and kind = 'site'`,
      );
      app.clock.set('2027-01-12T09:00:00Z');
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
  return world;
}
export type World = Awaited<ReturnType<typeof createWorld>>;

/** Keys that are made for the run of a test, in the forms of Apple and of Google. */
export const appleCredential = () => ({
  issuer_id: '57246542-96fe-1a63-e053-0824d011072a',
  key_id: '2X9R4HXF34',
  private_key: generateKeyPairSync('ec', { namedCurve: 'P-256' })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString()
    .trim(),
});
export const playCredential = (reports_bucket: string | null) => ({
  client_email: 'superseo@codonic-play.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString(),
  private_key_id: 'key-0001',
  reports_bucket,
});
export const token = { access_token: 'made-up-token', expires_in: 3600, token_type: 'Bearer' };
