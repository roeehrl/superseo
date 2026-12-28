/**
 * What no way around a check may open: a guard that is on, a yes that is given later, a field that is left out,
 * a part of a line that needs more, and a call that cannot be read.
 */
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { operation, refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildApiToken } from '@superseo/testing/builders/access';
import { buildFact, buildProduct } from '@superseo/testing/builders/product';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createRates } from '../../src/adapters/rates.ts';
import type { ReadContext, WriteContext } from '../../src/context.ts';
import { type AnyHandler, person } from '../../src/declare.ts';
import { deskOf, giveApproval } from '../../src/domain/release/index.ts';
import { group, linesOf } from './lines.ts';

const aboutFact = z.strictObject({ fact_id: z.uuid().optional(), product_id: z.uuid().optional() });
type AboutFact = z.output<typeof aboutFact>;
const nothing = z.strictObject({});

async function checked(ctx: ReadContext, { fact_id }: AboutFact): Promise<void> {
  if (fact_id === undefined) return;
  const fact = await ctx.trx
    .selectFrom('facts')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', fact_id)
    .executeTakeFirst();
  if (fact === undefined) throw refuse.notFound('fact');
  ctx.inScope(fact.product_id);
}
/** It writes a row, so that a test sees whether it ran. */
async function acts(ctx: WriteContext, input: AboutFact) {
  await checked(ctx, input);
  const { id } = await ctx.trx
    .insertInto('facts')
    .values({ org_id: ctx.orgId, statement: `${ctx.operation} ran`, source_place: 'A test' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await ctx.enqueue({ kind: 'run.step', payload: { run_id: id } });
  ctx.record({ kind: 'fact', id });
  return {};
}
const same: AnyHandler = {
  run(ctx: WriteContext) {
    ctx.unchanged();
    return {};
  },
} as AnyHandler;
const line = (input: z.ZodObject, handler: unknown): [ReturnType<typeof operation>, AnyHandler] => [
  operation({ input, output: nothing }),
  handler as AnyHandler,
];

const groups = [
  group('main', 'source', {
    'source.pull_request_open': line(aboutFact, {
      async would(ctx: ReadContext, input: AboutFact) {
        await checked(ctx, input);
        return { what: 'It opens a pull request.' };
      },
      run: acts,
    }),
    'source.audit_start': line(aboutFact, { run: acts }),
  }),
  group('main', 'approval', {
    'approval.give': line(z.strictObject({ approval_id: z.uuid(), fingerprint: z.string().optional() }), {
      would: () => ({ what: 'It runs.' }),
      async run(
        ctx: WriteContext,
        { approval_id, fingerprint }: { approval_id: string; fingerprint?: string },
      ) {
        if (fingerprint !== undefined) await giveApproval(deskOf(ctx), { approval_id, fingerprint });
        await ctx.runApproved(approval_id);
        return {};
      },
    }),
  }),
  group('main', 'org', {
    'org.delete': line(nothing, {
      ...person({
        payload: z.object({ org_id: z.string() }),
        request: (ctx) => ({ payload: { org_id: ctx.orgId }, product_id: null, standing_kind: null }),
        run: (ctx) => acts(ctx, {}),
      }),
    }),
  }),
  group('main', 'knowledge', {
    'knowledge.pin': line(nothing, {
      run(ctx: WriteContext) {
        ctx.needRole('admin');
        ctx.unchanged();
        return {};
      },
    }),
  }),
  group('admin', 'gui', { 'gui.prefs_set': line(nothing, same), 'gui.showing_stop': line(nothing, same) }),
  group('admin', 'customer', {
    'customer.note_add': line(z.strictObject({ org_id: z.uuid().optional() }), same),
    'customer.delete': line(
      z.strictObject({ org_id: z.uuid() }),
      person({
        payload: z.object({ org_id: z.string() }),
        request: (_ctx, input: { org_id: string }) => ({
          payload: input,
          product_id: null,
          standing_kind: null,
        }),
        run(ctx) {
          ctx.unchanged();
          return {};
        },
      }),
    ),
  }),
];

/** The contracts of these lines are the test's own. */
interface Free {
  call(
    name: string,
    input: unknown,
    options?: object,
  ): Promise<{
    status: string;
    approval?: { id: string; fingerprint: string };
    refusal?: { reason: string; field?: string };
  }>;
  refused(
    name: string,
    input: unknown,
  ): Promise<{ reason: string; field?: string; needs?: string; next?: { text: string } }>;
}
const free = (calls: object): Free => calls as Free;

let app: TestApp;
const redis = new Redis('redis://127.0.0.1:6379/0', {
  keyPrefix: `guards:${globalThis.crypto.randomUUID()}:`,
});
let pad: string;
let fix: string;
let foreign: string;
let theirs: { id: string };
let supervisor: Free;
beforeAll(async () => {
  app = await createTestApp({ loaders: (server) => linesOf(server, groups) });
  pad = (await buildProduct(app.build, { org_id: codonic.id, key: 'pad2' })).id;
  fix = (await buildProduct(app.build, { org_id: codonic.id, key: 'fix2' })).id;
  foreign = (await buildProduct(app.build, { org_id: tidewater.id, key: 'tide2' })).id;
  theirs = await buildFact(app.build, { org_id: codonic.id, product_id: fix, statement: 'FIX ONLY' });
  supervisor = free(app.platformAgent('supervisor', { productId: pad }));
});
afterAll(async () => {
  redis.disconnect();
  await app.close();
});

const change = (
  table: 'org_settings' | 'approvals' | 'facts' | 'platform_approvals',
  set: object,
  id?: string,
) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table as 'approvals')
      .set(set as never)
      .where((id === undefined ? 'org_id' : 'id') as 'id', '=', id ?? codonic.id)
      .execute(),
  );
const rows = async (query: string) => (await app.database.pool('superseo_owner').query(query)).rows;
const ran = (name: string) => rows(`select id from facts where statement = '${name} ran'`);
const requests = () => rows('select id from approvals');
const guard = () =>
  change('org_settings', {
    breakpoints: json({ pull_request: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } }),
    autonomy: json({
      research_and_drafts: { value: 'wait', set_by: null, set_at: '2027-01-12T09:00:00.000Z' },
    }),
  });
afterEach(() => change('org_settings', { breakpoints: json({}), autonomy: json({}) }));
const give = async (calls: Free, approval: { id: string; fingerprint: string } | undefined) =>
  calls.call(
    'approval.give',
    { approval_id: approval?.id, fingerprint: approval?.fingerprint },
    { confirm: true },
  );

describe('a call that a guard catches', () => {
  test.each(['source.pull_request_open', 'source.audit_start'])(
    '%s of another product is refused as it is without the guard',
    async (name) => {
      expect(await supervisor.refused(name, { fact_id: theirs.id })).toMatchObject({ reason: 'scope' });
      await guard();
      const before = await requests();
      expect(await supervisor.refused(name, { fact_id: theirs.id })).toMatchObject({ reason: 'scope' });
      expect(await supervisor.refused(name, { fact_id: pad })).toMatchObject({ reason: 'not_found' });
      expect(await requests()).toEqual(before);
      expect(await ran(name)).toEqual([]);
    },
  );

  test('is tried and undone, and runs once with the yes', async () => {
    await guard();
    const own = await buildFact(app.build, { org_id: codonic.id, product_id: pad });
    const events = (await app.events()).length;
    const asked = await supervisor.call('source.audit_start', { fact_id: own.id });
    expect(asked.status).toBe('pending_approval');
    expect(await ran('source.audit_start')).toEqual([]);
    expect(app.fakes.jobs.of('run.step')).toEqual([]);
    expect((await app.events()).slice(events).map((event) => event.name)).toEqual(['approval.requested']);
    expect((await give(free(app.as.owner), asked.approval)).status).toBe('ok');
    expect(await ran('source.audit_start')).toHaveLength(1);
  });

  test('keeps the limit of the agent that asked, whoever says yes', async () => {
    await guard();
    const own = await buildFact(app.build, { org_id: codonic.id, product_id: pad });
    const asked = await supervisor.call('source.pull_request_open', { fact_id: own.id }, { confirm: true });
    await change('facts', { product_id: fix }, own.id);
    expect(await give(free(app.as.owner), asked.approval)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'scope' },
    });
    expect(await ran('source.pull_request_open')).toEqual([]);
    // The same request of a person's agent has no such limit.
    const theirAgent = await free(app.agent.operate).call(
      'source.pull_request_open',
      { fact_id: theirs.id },
      { confirm: true },
    );
    expect((await give(free(app.as.owner), theirAgent.approval)).status).toBe('ok');
  });

  test('names a product of this organization, or it is not found', async () => {
    await guard();
    for (const product_id of [foreign, '00000000-0000-4000-8000-000000000001']) {
      for (const name of ['source.pull_request_open', 'source.audit_start']) {
        expect(await free(app.agent.operate).refused(name, { product_id })).toMatchObject({
          reason: 'not_found',
        });
      }
    }
  });
});

describe('an agent of one product that names none', () => {
  test('reads that product and the organization, and nothing of another', async () => {
    const calls = app.platformAgent('supervisor', { productId: pad });
    await buildFact(app.build, { org_id: codonic.id, product_id: pad, statement: 'PAD ONLY' });
    const listed = JSON.stringify(await calls.ok('fact.list', {}));
    expect(listed).toContain('PAD ONLY');
    expect(listed).not.toContain('FIX ONLY');
    expect(JSON.stringify(await app.as.viewer.ok('fact.list', {}))).toContain('FIX ONLY');
  });
});

describe('a part of a line that needs an admin', () => {
  test('needs the level of an admin too', async () => {
    expect(await app.agent.operate.refused('knowledge.pin', {})).toMatchObject({
      reason: 'level',
      needs: 'administer',
    });
    expect((await free(app.agent.administer).call('knowledge.pin', {})).status).toBe('ok');
    expect((await free(app.as.owner).call('knowledge.pin', {})).status).toBe('ok');
    expect(await app.as.member.refused('knowledge.pin', {})).toMatchObject({ reason: 'role' });
  });
});

describe('a scoped admin', () => {
  test('may do what is about no organization, and names one where the line has the field', async () => {
    const scoped = free(app.staff.scoped);
    for (const name of ['gui.prefs_set', 'gui.showing_stop']) {
      expect((await scoped.call(name, {})).status, name).toBe('ok');
    }
    expect(await scoped.refused('customer.note_add', {})).toMatchObject({
      reason: 'invalid',
      field: 'org_id',
    });
  });
});

describe('a request of the admin server that names a customer', () => {
  test("is in the customer's own access log", async () => {
    const { status } = await free(app.staff.owner).call('customer.delete', { org_id: codonic.id });
    expect(status).toBe('pending_approval');
    expect(await rows("select * from access_log where operation = 'customer.delete'")).toMatchObject([
      { org_id: codonic.id, kind: 'admin_operation' },
    ]);
  });
});

describe('an approval whose stored payload was changed', () => {
  const mismatches = () =>
    rows("select record_id, record_kind, org_id from security_events where kind = 'approval_hash_mismatch'");
  const ask = async () =>
    (await free(app.agent.operate).call('thread.reply_send', { thread_id: pad, body: crypto.randomUUID() }))
      .approval;

  test('cannot be given a yes: it is closed, with a security event', async () => {
    const approval = await ask();
    await change('approvals', { payload: json({ thread_id: pad, final_text: 'Other words' }) }, approval?.id);
    expect(await give(free(app.as.owner), approval)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'state' },
    });
    expect(await mismatches()).toEqual([
      { record_id: approval?.id, record_kind: 'approval', org_id: codonic.id },
    ]);
    expect((await app.find('approvals', approval?.id ?? ''))?.state).toBe('cancelled');
  });

  test('does not run after its yes: it is void, with a security event', async () => {
    const approval = await ask();
    const id = approval?.id ?? '';
    await app.approve(id);
    await change('approvals', { payload: json({ thread_id: pad, final_text: 'Other words' }) }, id);
    const before = (await mismatches()).length;
    expect(await app.runApproved(id)).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    expect((await mismatches()).slice(before)).toMatchObject([{ record_id: id }]);
    expect((await app.find('approvals', id))?.state).toBe('void');
    expect(await app.runApproved(id)).toMatchObject({ status: 'refused' });
    expect(await mismatches()).toHaveLength(before + 1);
  });

  test('of the platform is refused with its event too', async () => {
    const { approval } = await free(app.staff.owner).call('customer.delete', { org_id: tidewater.id });
    const id = approval?.id ?? '';
    await app.approve(id, 'admin');
    await change('platform_approvals', { input: json({ org_id: codonic.id }) }, id);
    expect(await app.runApproved(id, 'admin')).toMatchObject({ status: 'refused' });
    expect(await mismatches()).toContainEqual({
      record_id: id,
      record_kind: 'platform_approval',
      org_id: null,
    });
    expect(app.fakes.release.changed).toContain(id);
  });
});

describe('an approved request that is refused as it runs', () => {
  test('leaves an audit row with its reason', async () => {
    const { approval } = await free(app.agent.operate).call('thread.reply_send', {
      thread_id: pad,
      body: 'It waits',
    });
    expect(await app.runApproved(approval?.id ?? '')).toMatchObject({ status: 'refused' });
    expect((await app.audit('thread.reply_send')).at(-1)).toMatchObject({
      outcome: 'refused',
      refusal_reason: 'state',
      record_id: approval?.id,
      job_kind: 'release.second_reader',
      details: { approval_id: approval?.id },
    });
  });
});

describe('text that the database cannot hold', () => {
  test.each(['a\u0000b', 'half \ud83d of a pair'])('is refused with its field: %j', async (statement) => {
    const propose = { product_id: null, statement, source: { place: 'A page' } };
    expect(await app.as.member.refused('fact.propose', propose)).toMatchObject({
      reason: 'invalid',
      field: 'statement',
    });
    expect(
      await app.as.member.refused('fact.propose', {
        ...propose,
        statement: 'Fine',
        source: { place: statement },
      }),
    ).toMatchObject({ field: 'source.place' });
    expect(
      await free(app.agent.operate).call(
        'fact.propose',
        { ...propose, statement: 'Fine' },
        { key: `long enough ${statement}` },
      ),
    ).toMatchObject({ status: 'refused', refusal: { reason: 'invalid', field: 'idempotency_key' } });
    expect(await app.agent.operate.refused('fact.propose', { [statement]: 1 })).toMatchObject({
      reason: 'invalid',
    });
  });

  test('a whole pair is kept, and a deep input is no fault of ours', async () => {
    const statement = 'It is fast \u{1F600}';
    const fact = await app.as.member.ok('fact.propose', {
      product_id: null,
      statement,
      source: { place: 'A page' },
    });
    expect(fact.statement).toBe(statement);
    let deep: unknown = 'a\u0000b';
    for (let n = 0; n < 100_000; n += 1) deep = [deep];
    expect(await app.agent.operate.refused('fact.propose', deep)).toMatchObject({ reason: 'invalid' });
  });
});

describe("a script's token", () => {
  const http = (server: TestApp, headers: Record<string, string> = {}) => ({
    get: (url: string) =>
      server.main.http.inject({ url, headers: { authorization: 'Bearer script-guards', ...headers } }),
    post: (url: string, payload: string | object) =>
      server.main.http.inject({
        method: 'POST',
        url,
        headers: {
          authorization: 'Bearer script-guards',
          'content-type': 'application/json',
          ...headers,
        },
        payload,
      }),
  });
  const withToken = (server: TestApp) =>
    buildApiToken(server.build, 'script-guards', {
      identity_id: people.dana.identityId,
      org_id: codonic.id,
      kind: 'script',
      label: 'A nightly script',
      level: 'administer',
    });
  beforeAll(() => withToken(app));

  test('reads each part of a cut answer by the header that the answer names', async () => {
    const seen: number[] = [];
    let of = 1;
    for (let part = 1; part <= of; part += 1) {
      const answer = (
        await http(app, { 'x-superseo-part': String(part) }).get('/v1/lead/list?count=900')
      ).json();
      of = answer.part.of;
      if (part < of) expect(answer.part.narrow).toContain(`x-superseo-part: ${part + 1}`);
      seen.push(...answer.data.items.map((item: { n: number }) => item.n));
    }
    expect(of).toBeGreaterThan(3);
    expect(seen).toEqual(Array.from({ length: 900 }, (_, n) => n));
    const long = await http(app, { 'x-superseo-characters': '60000' }).get('/v1/lead/list?count=900');
    expect(long.json().part.of).toBeLessThan(of);
    expect(long.payload.length).toBeLessThanOrEqual(60_000);
    for (const wrong of ['0', '-1', 'two', '1.5']) {
      const response = await http(app, { 'x-superseo-part': wrong }).get('/v1/lead/list?count=1');
      expect(response.json()).toMatchObject({ refusal: { reason: 'invalid', field: 'x-superseo-part' } });
    }
  });

  test('a call that cannot be read is logged as any other', async () => {
    const before = (await rows('select id from mcp_calls')).length;
    const { post } = http(app);
    expect((await post('/v1/settings/update', { nope: 1 })).json()).toMatchObject({
      refusal: { reason: 'invalid', field: 'nope' },
    });
    const broken = await post('/v1/settings/update', '{');
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toMatchObject({ refusal: { reason: 'invalid', field: 'body' } });
    expect(await rows('select id from mcp_calls')).toHaveLength(before + 2);
    expect((await app.audit('settings.update')).map((row) => row.outcome)).toEqual(['refused', 'refused']);
  });

  test('a burst of calls that cannot be read ends at the limit', async () => {
    const limited = await createTestApp({
      ports: { rates: createRates({ redis, clock: { now: () => new Date('2027-01-12T09:00:00Z') } }) },
    });
    try {
      await withToken(limited);
      const codes: number[] = [];
      for (let n = 0; n < 32; n += 1) {
        codes.push(
          (await http(limited).post('/v1/settings/update', n % 2 === 0 ? { nope: 1 } : '{')).statusCode,
        );
      }
      expect(codes).toEqual([...Array.from({ length: 30 }, () => 400), 429, 429]);
    } finally {
      await limited.close();
    }
  });
});

// The last: it moves the clock.
describe('deleting the organization', () => {
  test('needs a fresh sign-in for the yes, not only for the call', async () => {
    const asked = await free(app.agent.administer).call('org.delete', {}, { confirm: true });
    expect(asked.status).toBe('pending_approval');
    await app.clock.advance(3_600_000);
    expect(await give(free(app.as.owner), asked.approval)).toMatchObject({
      status: 'refused',
      refusal: { reason: 'expired', next: { screen: 'SignIn' } },
    });
    expect(await ran('org.delete')).toEqual([]);
    expect((await app.find('approvals', asked.approval?.id ?? ''))?.state).toBe('pending');
  });

  test('needs one for the run too, when the yes is there already', async () => {
    const [row] = await rows("select id from approvals where operation = 'org.delete'");
    await expect(app.approve(row.id)).rejects.toThrow('a sign-in of the last 10 minutes');
    const later = app.clock.now();
    app.clock.set(new Date(later.getTime() - 3_600_000));
    await app.approve(row.id);
    app.clock.set(later);
    const run = await free(app.as.owner).call('approval.give', { approval_id: row.id }, { confirm: true });
    expect(run).toMatchObject({ status: 'refused', refusal: { reason: 'expired' } });
    expect(await ran('org.delete')).toEqual([]);
  });
});
