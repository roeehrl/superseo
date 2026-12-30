import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import { buildKnowledgeItem } from '@superseo/testing/builders/knowledge_agents';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const missing = '00000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

type Input = AdminInput<'research.run_start'>;
const scan = { kind: 'scan', product_type: 'store_app', surface: 'stores' } as const;
const start = (input: Input) => app.staff.admin.ok('research.run_start', input);
const refused = (input: Input) => app.staff.admin.refused('research.run_start', input);
const last = (kind: Parameters<typeof app.fakes.jobs.of>[0]) => app.fakes.jobs.of(kind).at(-1);

conforms('admin', 'research', () => app, { 'research.run_start': () => scan });

describe('research.run_start', () => {
  test('names the kind of run, what it is about and what it may cost before anything starts', async () => {
    const { id } = await buildKnowledgeItem(app.build, { title: 'The API ends', kind: 'dated_change' });
    const ask = (input: Input) => app.staff.admin.call('research.run_start', input);
    const before = app.fakes.jobs.of('research.watch').length;
    const spends = "It spends the platform's own model budget, and stops at $3.00.";
    expect(await ask(scan)).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringMatching(/^A Scan .* store app, stores\. /), cost_micros: 3_000_000 },
    });
    expect(await ask({ kind: 'verify', knowledge_item_id: id })).toMatchObject({
      would: { what: expect.stringMatching(/^A Verify .*"The API ends"/) },
    });
    expect(await ask({ kind: 'watch', knowledge_item_id: id })).toMatchObject({
      would: { what: expect.stringContaining(spends) },
    });
    expect(app.fakes.jobs.of('research.watch')).toHaveLength(before);
  });

  test('a scan is queued for its pair, under the id that its proposals name', async () => {
    const done = await start(scan);
    expect(done).toEqual({
      kind: 'scan',
      about: 'store app, stores',
      run_id: expect.any(String),
      knowledge_item_id: null,
      queued_at: app.clock.now().toISOString(),
    });
    expect(last('research.scan')).toMatchObject({
      payload: { product_type: 'store_app', surface: 'stores', origin_run_id: done.run_id },
      // The key of the scheduled one, so that both are one run.
      key: 'research.scan:store_app:stores',
    });
    const audit = (await app.audit('research.run_start')).at(-1);
    expect(audit).toMatchObject({ outcome: 'ok' });
    expect(JSON.stringify(audit)).toContain('store_app');
  });

  test('a verify and a watch are queued for their item', async () => {
    const { id } = await buildKnowledgeItem(app.build, { title: 'The API ends', kind: 'dated_change' });
    expect(await start({ kind: 'verify', knowledge_item_id: id })).toMatchObject({
      about: 'The API ends',
      run_id: null,
      knowledge_item_id: id,
    });
    expect(last('research.verify')).toMatchObject({
      payload: { knowledge_item_id: id },
      key: `research.verify:${id}`,
    });
    await start({ kind: 'watch', knowledge_item_id: id });
    expect(last('research.watch')).toMatchObject({
      payload: { knowledge_item_id: id },
      key: `research.watch:${id}`,
    });
    expect((await app.events(null)).at(-1)).toMatchObject({ record_kind: 'knowledge_item', record_id: id });
  });

  test('refuses what the kind of run cannot take', async () => {
    const tactic = (await buildKnowledgeItem(app.build)).id;
    const retired = (await buildKnowledgeItem(app.build, { state: 'retired' })).id;
    const cases: [Input, Record<string, string>][] = [
      [
        { kind: 'scan', surface: 'stores' },
        { reason: 'invalid', field: 'product_type' },
      ],
      [
        { kind: 'scan', product_type: 'store_app' },
        { reason: 'invalid', field: 'surface' },
      ],
      [
        { ...scan, knowledge_item_id: tactic },
        { reason: 'invalid', field: 'knowledge_item_id' },
      ],
      [{ kind: 'verify' }, { reason: 'invalid', field: 'knowledge_item_id' }],
      [
        { ...scan, kind: 'verify' },
        { reason: 'invalid', field: 'product_type' },
      ],
      [
        { kind: 'watch', surface: 'stores' },
        { reason: 'invalid', field: 'surface' },
      ],
      [
        { kind: 'watch', knowledge_item_id: tactic },
        { reason: 'invalid', field: 'knowledge_item_id' },
      ],
      [{ kind: 'verify', knowledge_item_id: retired }, { reason: 'state' }],
      [{ kind: 'verify', knowledge_item_id: missing }, { reason: 'not_found' }],
    ];
    for (const [input, refusal] of cases) expect(await refused(input)).toMatchObject(refusal);
  });
});
