/** Exports and traces: what they hold, what they never hold, and that nothing of another organization is in one. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { orgFileKey } from '@superseo/api-contract/ports';
import { type JsonObject, json } from '@superseo/db';
import { loadTenancyMap } from '@superseo/db/tenancy-map';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csvField } from '../src/export/build.ts';
import { exportRecords } from '../src/export/records.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const day = 86_400_000;
let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(async () => {
  await worker.pool.query('delete from graphile_worker._private_jobs');
});

async function file(
  holds: JsonObject | null,
  {
    type = 'application/json',
    orgId = codonic.id as string | null,
    kind = 'export',
    runId = null as string | null,
  } = {},
) {
  const id = app.main.api.ids.next();
  await app.build.row('files', {
    id,
    org_id: orgId,
    kind,
    name: 'A file',
    r2_key: orgId === null ? `platform/export/${id}` : orgFileKey(orgId, kind, id),
    content_type: type,
    holds: holds === null ? null : (json(holds) as never),
    run_id: runId,
  });
  return id;
}
const bytesOf = (key: string) => app.fakes.files.kept.get(key)?.body.toString('utf8');
async function exported(holds: JsonObject, type?: string, orgId: string | null = codonic.id) {
  const id = await file(holds, { orgId, ...(type === undefined ? {} : { type }) });
  await worker.add('data.export', { ...(orgId === null ? {} : { org_id: orgId }), file_id: id });
  const [end] = await worker.work();
  const row = await app.find('files', id);
  return { outcome: end?.outcome, row, text: bytesOf(row?.r2_key ?? '') };
}
const factOf = (orgId: string, productId: string, statement: string, createdAt = app.clock.now()) =>
  app.build.row('facts', {
    org_id: orgId,
    product_id: productId,
    statement,
    source_place: 'The README',
    created_at: createdAt,
  });

describe('an export', () => {
  it('holds the chosen records of its organization alone, for 7 days', async () => {
    const mine = await buildProduct(app.build, { org_id: codonic.id, name: 'Editor' });
    const other = await buildProduct(app.build, { org_id: codonic.id, name: 'Viewer' });
    const theirs = await buildProduct(app.build, { org_id: tidewater.id, name: 'Tides' });
    await factOf(codonic.id, mine.id, 'It runs on Linux');
    await factOf(codonic.id, mine.id, 'It is old', new Date(app.clock.now().getTime() - 30 * day));
    await factOf(codonic.id, other.id, 'It opens files');
    await factOf(tidewater.id, theirs.id, 'It knows the sea');

    const whole = await exported({ records: ['products', 'facts'] });
    expect(whole).toMatchObject({ outcome: 'done', row: { state: 'ready' } });
    expect(whole.row?.expires_at).toEqual(new Date(app.clock.now().getTime() + 7 * day));
    expect(whole.row?.size_bytes).toBe(Buffer.byteLength(whole.text ?? ''));
    const { organization_id, records } = JSON.parse(whole.text ?? '');
    expect(organization_id).toBe(codonic.id);
    expect(records.products.map(({ name }: { name: string }) => name).sort()).toEqual(['Editor', 'Viewer']);
    expect(records.facts).toHaveLength(3);
    expect(whole.text).not.toContain('It knows the sea');

    const today = app.clock.now().toISOString().slice(0, 10);
    const some = await exported({ records: ['facts'], from: today, to: today, product_id: mine.id });
    const { facts } = JSON.parse(some.text ?? '').records;
    expect(facts.map(({ statement }: { statement: string }) => statement)).toEqual(['It runs on Linux']);
  });

  it('writes multi-table jsonl exports as one JSON object per line with org and date filtering', async () => {
    const mine = await buildProduct(app.build, {
      org_id: codonic.id,
      name: 'JsonlMine',
      created_at: app.clock.now(),
    });
    const theirs = await buildProduct(app.build, {
      org_id: tidewater.id,
      name: 'JsonlTheirs',
      created_at: app.clock.now(),
    });
    const today = app.clock.now().toISOString().slice(0, 10);
    await factOf(codonic.id, mine.id, 'Fresh jsonl fact');
    await factOf(codonic.id, mine.id, 'Stale jsonl fact', new Date(app.clock.now().getTime() - 10 * day));
    await factOf(tidewater.id, theirs.id, 'Foreign jsonl fact');

    const { outcome, row, text } = await exported(
      { records: ['products', 'facts'], from: today, to: today, product_id: mine.id },
      'application/x-ndjson',
    );
    expect(outcome).toBe('done');
    expect(row).toMatchObject({ state: 'ready', content_type: 'application/x-ndjson' });
    expect(row?.size_bytes).toBe(Buffer.byteLength(text ?? ''));
    const rawLines = (text ?? '').trimEnd().split('\n');
    const parsed = rawLines.map(
      (line) => JSON.parse(line) as { table: string; row: Record<string, unknown> },
    );
    const productRows = parsed.filter((entry) => entry.table === 'products');
    const factRows = parsed.filter((entry) => entry.table === 'facts');
    expect(productRows).toHaveLength(1);
    expect(productRows[0]?.row.name).toBe('JsonlMine');
    expect(factRows.map((entry) => entry.row.statement)).toEqual(['Fresh jsonl fact']);
    expect(text).not.toContain('Foreign jsonl fact');
    expect(text).not.toContain('Stale jsonl fact');
  });

  it('is a table for one kind of record, with every row of more than one page', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'Many' });
    await worker.pool.query(
      `insert into facts (org_id, product_id, statement, source_place)
       select $1, $2, '=1+' || n || ', "so"', 'A list' from generate_series(1, 2500) n`,
      [codonic.id, product.id],
    );
    const { row, text } = await exported({ records: ['facts'], product_id: product.id }, 'text/csv');
    expect(row?.state).toBe('ready');
    const lines = (text ?? '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(2501);
    expect(lines[0]?.split(',')).toEqual(expect.arrayContaining(['id', 'statement']));
    expect(new Set(lines).size).toBe(2501);
    expect(text).toContain(`"'=1+7, ""so"""`);
    expect(csvField(-3)).toBe('-3');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
  });

  it('can read every kind of record it offers, and no walled secret is among them', async () => {
    const { outcome, text } = await exported({ records: [...exportRecords] });
    expect(outcome).toBe('done');
    expect(Object.keys(JSON.parse(text ?? '').records)).toEqual([...exportRecords]);
    const { tables } = await loadTenancyMap();
    for (const name of exportRecords) expect(['org', 'log'], name).toContain(tables[name]?.shape);
  });

  it('says no model’s name at any level, and why a route was chosen only at the full one', async () => {
    await app.build.row('model_calls', {
      org_id: codonic.id,
      task: 'drafter.write',
      provider: 'fake',
      model: 'the-name-of-the-model',
      route_reason: 'the-rule-of-the-route',
      outcome: 'ok',
    });
    const ledger = async (level: string) => {
      await worker.pool.query('update org_settings set level_ceiling = $1', [level]);
      return (await exported({ records: ['model_calls'] })).text ?? '';
    };
    const low = await ledger('outcomes');
    expect(low).toContain('drafter.write');
    expect(low).not.toContain('the-rule-of-the-route');
    const full = await ledger('full');
    expect(full).toContain('the-rule-of-the-route');
    expect(low + full).not.toContain('the-name-of-the-model');
    await worker.pool.query("update org_settings set level_ceiling = 'summaries'");
  });

  it('fails with a reason, and leaves no part of a file', async () => {
    const wrong = await exported({ records: ['sessions'] });
    expect(wrong).toMatchObject({
      outcome: 'failed',
      row: { state: 'failed', failed_reason: 'The export names records that cannot be exported' },
      text: undefined,
    });
    const two = await exported({ records: ['facts', 'products'] }, 'text/csv');
    expect(two).toMatchObject({
      outcome: 'failed',
      row: { failed_reason: 'A CSV file holds one kind of record' },
    });
  });

  it('of another organization’s file does nothing', async () => {
    const id = await file({ records: ['facts'] });
    await worker.add('data.export', { org_id: tidewater.id, file_id: id });
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect((await app.find('files', id))?.state).toBe('preparing');
  });

  it('of the platform audit log exports only platform rows and matches audit.export row_count', async () => {
    const platformId = app.main.api.ids.next();
    const customerId = app.main.api.ids.next();
    await worker.pool.query(
      `insert into audit_log (id, org_id, app, caller_kind, operation, effect, outcome, at)
       values ($1, null, 'admin', 'person', 'org.list', 'READ', 'ok', $3),
              ($2, $4, 'app', 'person', 'fact.create', 'WRITE', 'ok', $3)`,
      [platformId, customerId, app.clock.now(), codonic.id],
    );
    const created = await app.staff.owner.ok('audit.export', { format: 'json' });
    const row = await app.find('files', created.file_id);
    await worker.add('data.export', { file_id: created.file_id });
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    const parsed = JSON.parse(bytesOf(row?.r2_key ?? '') ?? '{}');
    const exportedRows: { id: string; operation: string }[] = parsed.records.audit_log;
    // audit.export logs itself after computing row_count; every other row matches row_count and excludes customer rows.
    expect(exportedRows.filter((entry) => entry.operation !== 'audit.export')).toHaveLength(
      created.row_count,
    );
    const exportedIds = exportedRows.map((entry) => entry.id);
    expect(exportedIds).toContain(platformId);
    expect(exportedIds).not.toContain(customerId);
  });
});

describe('a trace', () => {
  async function run(productId: string) {
    const made = await app.build.row('runs', {
      org_id: codonic.id,
      agent_type: 'drafter',
      product_id: productId,
      trigger: 'event',
      state: 'done',
      budget_micros: 1_000_000,
      max_steps: 40,
      started_at: app.clock.now(),
      finished_at: new Date(app.clock.now().getTime() + 5000),
    });
    const step = await app.build.row('run_steps', {
      org_id: codonic.id,
      run_id: made.id,
      seq: 1,
      kind: 'model_call',
      name: 'write',
      state: 'done',
      input_tokens: 120,
      output_tokens: 30,
      cost_micros: 77,
    });
    for (const [text, subject] of [
      ['The words of the organization', null],
      ['The words of the platform', 'playbooks'],
      ['The locked layers', 'safety_layers'],
    ] as const) {
      await app.build.row('run_content', {
        org_id: codonic.id,
        run_id: made.id,
        step_id: step.id,
        direction: 'input',
        kind: 'message',
        content: json({ text }) as never,
        subject,
      });
    }
    return made.id;
  }
  const destination = async (carries: string) => {
    const { services } = worker.worker;
    const secret = app.main.api.ids.next();
    const ciphertext = await services.app.transaction(
      { kind: 'job', app: 'app', orgId: codonic.id },
      async (trx) =>
        services.ports.secrets.seal(
          { trx, orgId: codonic.id, clock: app.clock } as never,
          { table: 'connection_secrets', id: secret },
          'X-Trace-Key: open sesame',
        ),
    );
    await worker.pool.query('delete from trace_destinations');
    await app.build.row('connection_secrets', {
      id: secret,
      org_id: codonic.id,
      used_for: 'trace_header',
      ciphertext,
    } as never);
    await app.build.row('trace_destinations', {
      org_id: codonic.id,
      url: 'https://traces.example/v1/traces',
      carries,
      header_secret_id: secret,
      header_set_at: app.clock.now(),
    });
  };

  it('goes to the organization’s own store with its header, and its content only when that was asked for', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'Traced' });
    const id = await run(product.id);
    await destination('time_and_cost');
    await worker.add('data.trace_export', { org_id: codonic.id, run_id: id });
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    const plain = worker.address.posted.at(-1);
    expect(plain).toMatchObject({
      url: 'https://traces.example/v1/traces',
      headers: { 'x-trace-key': 'open sesame', 'content-type': 'application/json' },
    });
    expect(plain?.body).not.toContain('The words');
    const { spans } = JSON.parse(plain?.body ?? '').resourceSpans[0].scopeSpans[0];
    expect(spans).toHaveLength(2);
    expect(spans[1]).toMatchObject({
      traceId: spans[0].traceId,
      parentSpanId: spans[0].spanId,
      name: 'chat write',
    });
    expect(spans[0].traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(spans[1].spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(spans[1].attributes).toContainEqual({
      key: 'gen_ai.usage.input_tokens',
      value: { intValue: '120' },
    });

    await destination('content');
    worker.address.answers(503);
    await worker.add('data.trace_export', { org_id: codonic.id, run_id: id });
    expect(await worker.work()).toMatchObject([{ outcome: 'tried_again' }]);
    const full = worker.address.posted.at(-1)?.body;
    expect(full).toContain('The words of the organization');
    expect(full).toContain('The locked layers');
    expect(full).not.toContain('The words of the platform');
    expect(full).toContain('superseo.hidden');
    worker.address.answers(204);
  });

  it('goes into the file that was listed for it', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'Filed' });
    const runId = await run(product.id);
    const sent = worker.address.posted.length;
    const id = await file(null, { kind: 'trace', runId });
    await worker.add('data.trace_export', { org_id: codonic.id, run_id: runId });
    await worker.work();
    const row = await app.find('files', id);
    expect(row?.state).toBe('ready');
    expect(bytesOf(row?.r2_key ?? '')).toContain('invoke_agent drafter');
    expect(worker.address.posted).toHaveLength(sent);
  });

  it('of another organization’s run is refused', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'Mine' });
    const runId = await run(product.id);
    await worker.add('data.trace_export', { org_id: tidewater.id, run_id: runId });
    expect(await worker.work()).toMatchObject([{ outcome: 'failed' }]);
  });

  it('at full level strips exact model IDs from model_routes and redacts model names in reasons', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'FullTrace' });
    await worker.pool.query("update org_settings set level_ceiling = 'full', level_own = 'full'");
    try {
      const made = await app.build.row('runs', {
        org_id: codonic.id,
        agent_type: 'drafter',
        product_id: product.id,
        trigger: 'event',
        state: 'failed',
        state_reason: 'Provider failed on secret-model-v9',
        budget_micros: 1_000_000,
        max_steps: 40,
        started_at: app.clock.now(),
        finished_at: new Date(app.clock.now().getTime() + 1000),
      });
      await app.build.row('model_calls', {
        org_id: codonic.id,
        run_id: made.id,
        task: 'drafter.write',
        provider: 'anthropic',
        model: 'secret-model-v9',
        outcome: 'timeout',
      });
      const step = await app.build.row('run_steps', {
        org_id: codonic.id,
        run_id: made.id,
        seq: 1,
        kind: 'model_call',
        name: 'write',
        state: 'failed',
        failed_reason: 'Timeout on secret-model-v9',
        provider: 'anthropic',
        tier: 'standard',
      });
      await app.build.row('run_content', {
        org_id: codonic.id,
        run_id: made.id,
        step_id: step.id,
        direction: 'output',
        kind: 'model_output',
        subject: 'model_routes',
        content: json({
          provider: 'anthropic',
          model: 'secret-model-v9',
          changed_from: { provider: 'openai', model: 'secret-fallback-1' },
          failed_tries: [{ provider: 'openai', model: 'secret-fallback-2', error: 'rate limit' }],
        }) as never,
      });
      const id = await file(null, { kind: 'trace', runId: made.id });
      await worker.add('data.trace_export', { org_id: codonic.id, run_id: made.id });
      await worker.work();
      const body = bytesOf((await app.find('files', id))?.r2_key ?? '') ?? '';
      expect(body).toContain('anthropic');
      expect(body).toContain('the model');
      expect(body).not.toContain('secret-model-v9');
      expect(body).not.toContain('secret-fallback-1');
      expect(body).not.toContain('secret-fallback-2');
    } finally {
      await worker.pool.query("update org_settings set level_ceiling = 'summaries', level_own = 'summaries'");
    }
  });

  it('at summaries level withholds guard.leak and rewritten chat.reply outputs, and omits state_reason for time_and_cost', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'LeakGuard' });
    const made = await app.build.row('runs', {
      org_id: codonic.id,
      agent_type: 'drafter',
      product_id: product.id,
      trigger: 'person',
      state: 'failed',
      state_reason: 'Stopped because secret-state-reason',
      budget_micros: 1_000_000,
      max_steps: 40,
      started_at: app.clock.now(),
      finished_at: new Date(app.clock.now().getTime() + 1000),
    });
    const leakStep = await app.build.row('run_steps', {
      org_id: codonic.id,
      run_id: made.id,
      seq: 1,
      kind: 'model_call',
      task: 'guard.leak',
      name: 'guard',
      state: 'done',
    });
    await app.build.row('run_content', {
      org_id: codonic.id,
      run_id: made.id,
      step_id: leakStep.id,
      direction: 'output',
      kind: 'model_output',
      subject: 'run_trace',
      content: json({ passage: 'TOP_SECRET_SYSTEM_PROMPT' }) as never,
    });
    const replyStep = await app.build.row('run_steps', {
      org_id: codonic.id,
      run_id: made.id,
      seq: 2,
      kind: 'model_call',
      task: 'chat.reply',
      name: 'reply',
      state: 'done',
    });
    await app.build.row('run_content', {
      org_id: codonic.id,
      run_id: made.id,
      step_id: replyStep.id,
      direction: 'input',
      kind: 'message',
      subject: 'run_trace',
      content: json({
        key: 'rewrite',
        messages: [
          {
            role: 'user',
            parts: [
              { type: 'text', text: 'hi' },
              { type: 'reasoning', text: 'HIDDEN_THOUGHT' },
            ],
          },
        ],
      }) as never,
    });
    await app.build.row('run_content', {
      org_id: codonic.id,
      run_id: made.id,
      step_id: replyStep.id,
      direction: 'output',
      kind: 'model_output',
      subject: 'run_trace',
      content: json({ text: 'LEAKED_REWRITE_ANSWER' }) as never,
    });
    const id = await file(null, { kind: 'trace', runId: made.id });
    await worker.add('data.trace_export', { org_id: codonic.id, run_id: made.id });
    await worker.work();
    const body = bytesOf((await app.find('files', id))?.r2_key ?? '') ?? '';
    expect(body).not.toContain('TOP_SECRET_SYSTEM_PROMPT');
    expect(body).not.toContain('LEAKED_REWRITE_ANSWER');
    expect(body).not.toContain('HIDDEN_THOUGHT');
    expect(body).toContain('superseo.hidden');

    await destination('time_and_cost');
    await worker.add('data.trace_export', { org_id: codonic.id, run_id: made.id });
    await worker.work();
    const tcBody = worker.address.posted.at(-1)?.body ?? '';
    expect(tcBody).not.toContain('secret-state-reason');
  });
});
