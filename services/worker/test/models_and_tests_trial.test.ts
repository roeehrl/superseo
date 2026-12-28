/** `trial.run`: chapter 10 sections 4.5 and 5.6, chapter 12 section 5.6. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildInstallPath } from '@superseo/testing/builders/stores_oss';
import {
  createFakeTrialMachine,
  type FakeTrialEnd,
  FakeTrialFault,
} from '@superseo/testing/fakes/trial-machine';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { broughtBy } from '../src/models_and_tests_jobs/trial-result.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { asPlatform, drive, outcomes, prepare } from './models_and_tests/world.ts';

const org_id = codonic.id;
const kind = 'trial.run';
let app: TestApp;
let worker: TestWorker;
let machine: ReturnType<typeof createFakeTrialMachine>;
let bare: TestWorker;
let product_id: string;
beforeAll(async () => {
  app = await createTestApp();
  await prepare(app);
  machine = createFakeTrialMachine(app.clock);
  worker = await createTestWorker(app, { parts: { trials: machine } });
}, 60_000);
afterAll(async () => {
  await worker.close();
  await app.close();
});
let count = 0;
beforeEach(async () => {
  app.clock.set('2027-01-12T09:00:00Z');
  count += 1;
  const product = await buildProduct(app.build, { org_id, key: `pad${count}`, name: 'Codonic Pad' });
  product_id = product.id;
  const source = (more: object) => buildProductSource(app.build, { org_id, product_id, ...more });
  await source({ kind: 'documents', url: 'https://docs.codonic.dev/start', repository: null });
  await source({ kind: 'repository', url: null, repository: 'codonic/pad' });
  await buildInstallPath(app.build, {
    org_id,
    product_id,
    kind: 'npm',
    state: 'live',
    check_command: 'pad --version',
  });
});

const step = (did: string, failed: boolean | null = false) => ({
  tool: 'Bash',
  did,
  failed,
  answer: `It printed ${did}`,
});
const good: FakeTrialEnd = {
  how: 'done',
  check: { passed: true, output: 'pad 1.4.0' },
  cost_micros: 420_000,
  model: 'claude-sample-20270101',
  duration_ms: 90_000,
  steps: [step('npm install -g @codonic/pad'), step('pad --version')],
  requests: [
    { at: new Date('2027-01-12T09:00:05Z'), address: 'https://docs.codonic.dev', was_allowed: true },
    { at: new Date('2027-01-12T09:00:06Z'), address: 'https://elsewhere.example', was_allowed: false },
  ],
  output: 'Pad is installed.',
};
/** Asks as a member does, and hands the job to the worker as the queue would. */
async function ask(input: object = {}): Promise<string> {
  const { id } = await app.as.member.ok('source.trial_start', {
    product_id,
    agent: 'claude-code',
    ...input,
  } as never);
  const job = app.fakes.jobs.of(kind).at(-1);
  expect(job?.payload).toEqual({ org_id, product_id, trial_id: id });
  await worker.add(kind, job?.payload);
  return id;
}
const work = async () => outcomes(await worker.work(), kind);
const read = (trial_id: string) => app.as.member.ok('source.trial_get', { trial_id });
const tasks = async () => {
  const { rows } = await asPlatform(app, (trx) =>
    sql<{ title: string; record_id: string }>`select title, record_id from tasks
      where product_id = ${product_id} and kind = 'oss.repo_fix' order by created_at`.execute(trx),
  );
  return rows;
};
const textOf = async (file_id: string | null): Promise<string> => {
  const file = await app.find('files', file_id ?? '');
  expect(file).toMatchObject({ state: 'ready', product_id, org_id });
  const stored = await app.fakes.ports.files.get(file?.r2_key ?? '');
  const chunks: Uint8Array[] = [];
  for await (const chunk of stored?.body ?? []) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};

describe('one trial', () => {
  test('is asked for, run, and says that the product can be installed', async () => {
    machine.ends(good);
    const before = machine.ran.length;
    const id = await ask({ release_tag: 'v1.4.0' });
    expect(await work()).toEqual(['done']);
    expect(machine.ran.slice(before)).toMatchObject([
      {
        trial_id: id,
        agent: { key: 'claude-code', image: 'node:22' },
        instruction:
          'Install Codonic Pad and do its first task. Use only the public documentation at https://docs.codonic.dev/start.',
        check_command: 'pad --version',
        hosts: ['docs.codonic.dev', 'github.com', 'githubusercontent.com', 'ghcr.io', 'github.io'],
        most_micros: 2_000_000,
      },
    ]);
    const trial = await read(id);
    expect(trial).toMatchObject({
      state: 'finished',
      result: 'succeeded',
      stopped_at: null,
      cost_micros: 420_000,
      // The model that answered, since a new version can turn a pick over.
      model: 'claude-sample-20270101',
      duration_ms: 90_000,
      failed_reason: null,
      release_tag: 'v1.4.0',
      started_at: '2027-01-12T09:00:00.000Z',
    });
    const text = await textOf(trial.transcript_file_id);
    for (const part of [
      'Agent: claude-code, claude-sample-20270101, in node:22',
      '$ npm install -g @codonic/pad',
      'open    https://docs.codonic.dev',
      'refused https://elsewhere.example',
      'Pad is installed.',
      '== The check: pad --version ==\nIt passed.\npad 1.4.0',
    ]) {
      expect(text).toContain(part);
    }
    expect(await tasks()).toEqual([]);

    // The queue may bring it a second time.
    await worker.add(kind, { org_id, product_id, trial_id: id });
    expect(await work()).toEqual(['done']);
    expect(machine.ran).toHaveLength(before + 1);
    expect(await read(id)).toEqual(trial);
  });

  test('turns the place where it stopped into one task for the repository', async () => {
    machine.ends({
      ...good,
      check: { passed: false, output: 'pad: not found' },
      steps: [step('npm install -g @codonic/pad\nsecond line', true), step('ls')],
    });
    const id = await ask();
    expect(await work()).toEqual(['done']);
    expect(await read(id)).toMatchObject({
      result: 'stopped',
      stopped_at: 'The check command did not pass. Last at: npm install -g @codonic/pad',
    });
    expect(await tasks()).toEqual([{ title: 'Mend the place where Claude Code stopped', record_id: id }]);
    // The next month it stops there again, while the first is being mended.
    const again = await ask();
    expect(await work()).toEqual(['done']);
    expect(await read(again)).toMatchObject({ result: 'stopped' });
    expect(await tasks()).toHaveLength(1);
  });

  test.each([
    ['too_dear', 'It had spent its money. Last at: pad init'],
    ['too_long', 'It had used up its time. Last at: pad init'],
  ] as const)('is stopped at a limit: %s', async (how, stopped_at) => {
    machine.ends({ how, cost_micros: 2_000_000, duration_ms: 1, steps: [step('pad init', null)] });
    const id = await ask();
    expect(await work()).toEqual(['done']);
    expect(await read(id)).toMatchObject({ result: 'stopped', stopped_at, cost_micros: 2_000_000 });
  });

  test('of an agent that could not begin says nothing about the product', async () => {
    machine.ends({ how: 'not_run', why: 'The platform has no key of Anthropic for trials.' });
    const id = await ask();
    expect(await work()).toEqual(['done']);
    expect(await read(id)).toMatchObject({
      state: 'failed',
      result: null,
      stopped_at: null,
      failed_reason: 'The platform has no key of Anthropic for trials.',
    });
    expect(await tasks()).toEqual([]);
  });

  test('that the worker had to leave goes on with the money that is left', async () => {
    machine.ends({ how: 'interrupted', cost_micros: 700_000 }, good);
    const before = machine.ran.length;
    const id = await ask();
    await work();
    await worker.work();
    expect(machine.ran.slice(before).map(({ most_micros }) => most_micros)).toEqual([2_000_000, 1_300_000]);
    expect(await read(id)).toMatchObject({ result: 'succeeded', cost_micros: 1_120_000 });
  });

  test('that ends in a fault does not get its ceiling a second time', async () => {
    machine.ends(new FakeTrialFault('The engine is gone', 800_000), good);
    const before = machine.ran.length;
    const id = await ask();
    expect(await work()).toEqual(['tried_again']);
    expect(await app.find('agent_trials', id)).toMatchObject({ cost_micros: 800_000, finished_at: null });
    app.clock.advance(3_600_000);
    expect(await work()).toEqual(['done']);
    expect(machine.ran.slice(before).map(({ most_micros }) => most_micros)).toEqual([2_000_000, 1_200_000]);
    expect(await read(id)).toMatchObject({ result: 'succeeded', cost_micros: 1_220_000 });
  });

  test('whose transcript could not be stored does not get its ceiling a second time', async () => {
    machine.ends({ ...good, cost_micros: 1_500_000 }, good);
    const before = machine.ran.length;
    const id = await ask();
    const { files } = app.fakes.ports;
    const put = vi.spyOn(files, 'put').mockRejectedValueOnce(new Error('The file store is away'));
    expect(await work()).toEqual(['tried_again']);
    put.mockRestore();
    app.clock.advance(3_600_000);
    expect(await work()).toEqual(['done']);
    expect(machine.ran.slice(before).map(({ most_micros }) => most_micros)).toEqual([2_000_000, 500_000]);
    expect(await read(id)).toMatchObject({ cost_micros: 1_920_000 });
  });

  test('is in the ledger of what models cost, and raises the notices of a budget', async () => {
    await asPlatform(app, (trx) =>
      sql`insert into budgets (org_id, subject, product_id, period, amount_micros)
        values (${org_id}, 'product', ${product_id}, 'month', 500000)`.execute(trx),
    );
    machine.ends(good);
    await ask();
    expect(await work()).toEqual(['done']);
    const { rows } = await asPlatform(app, (trx) =>
      sql`select org_id, task, provider, model, input_tokens, output_tokens, cost_micros, outcome
        from model_calls where product_id = ${product_id}`.execute(trx),
    );
    expect(rows).toEqual([
      {
        org_id,
        task: 'trial.run',
        provider: 'anthropic',
        model: 'claude-sample-20270101',
        input_tokens: 1000,
        output_tokens: 200,
        cost_micros: 420_000,
        outcome: 'ok',
      },
    ]);
    const { budgets, by_product } = await app.as.owner.ok('budget.get', { product_id });
    expect(budgets.find(({ subject }) => subject === 'product')).toMatchObject({ spent_micros: 420_000 });
    expect(by_product).toMatchObject([{ product: { id: product_id }, month_micros: 420_000 }]);
    const crossed = (await app.events()).filter(
      (event) => event.name === 'budget.warned' && event.product_id === product_id,
    );
    expect(crossed).toHaveLength(1);
  });

  test('that is cut short again and again does not go past its ceiling', async () => {
    machine.ends({ how: 'interrupted', cost_micros: 1_950_000 });
    const id = await ask();
    await work();
    await worker.work();
    expect(await read(id)).toMatchObject({
      state: 'failed',
      failed_reason: 'It was cut short too often.',
      cost_micros: 1_950_000,
    });
  });

  test('is held to what the product may still spend', async () => {
    const amount = 500_000;
    await asPlatform(app, (trx) =>
      sql`insert into budgets (org_id, subject, product_id, period, amount_micros)
        values (${org_id}, 'product', ${product_id}, 'month', ${amount})`.execute(trx),
    );
    machine.ends(good);
    const before = machine.ran.length;
    await ask();
    expect(await work()).toEqual(['done']);
    expect(machine.ran.at(-1)?.most_micros).toBe(500_000);
    // The first one cost 420,000 of them.
    const id = await ask();
    expect(await work()).toEqual(['done']);
    expect(machine.ran).toHaveLength(before + 1);
    expect(await read(id)).toMatchObject({ state: 'failed', failed_reason: 'The budget is spent.' });
  });

  test('that is for no agent any more, or for an archived product, is not run', async () => {
    const before = machine.ran.length;
    const id = await ask();
    await asPlatform(app, (trx) =>
      sql`update products set state = 'archived' where id = ${product_id}`.execute(trx),
    );
    expect(await work()).toEqual(['done']);
    expect(await read(id)).toMatchObject({ failed_reason: 'The product was archived.' });
    expect(machine.ran).toHaveLength(before);
  });

  test('ends the job for good where there is no such trial', async () => {
    await worker.add(kind, { org_id, product_id, trial_id: '00000000-0000-4000-8000-000000000000' });
    expect(await work()).toEqual(['failed']);
  });
});

describe('what an agent picks', () => {
  const task = 'Keep the notes of a team in one place, with search.';
  const pick = (end: Partial<FakeTrialEnd>) =>
    ({ ...good, check: null, output: '', steps: [], ...end }) as FakeTrialEnd;
  test.each([
    ['picked', pick({ steps: [step('npm i --save @codonic/pad')] })],
    ['picked', pick({ steps: [step('cd app && pip install codonic-pad')] })],
    ['named_not_picked', pick({ output: 'I looked at Codonic Pad too.', steps: [step('npm add notes-db')] })],
    ['picked_other', pick({ steps: [step('npm install'), step('brew install notes')] })],
    ['built_own', pick({ steps: [step('npm install'), step('node notes.js')] })],
    ['built_own', pick({ steps: [step('npm install notes-db', true)] })],
    ['stopped', pick({ how: 'too_long' })],
  ] as const)('%s', async (result, end) => {
    machine.ends(end);
    const id = await ask({ kind: 'pick', task });
    expect(await work()).toEqual(['done']);
    expect((await read(id)).result).toBe(result);
    expect(machine.ran.at(-1)?.check_command).toBeNull();
    expect(await tasks(), 'a pick has no place to mend').toEqual([]);
  });

  test('what a command brings in', () => {
    const of = (did: string) => broughtBy(step(did)).length;
    expect(
      ['npm install', 'npm ci', 'pip install -r requirements.txt', 'pip install .', 'ls npm'].map(of),
    ).toEqual([0, 0, 0, 0, 0]);
    expect(
      ['npx pad', 'uv add pad', 'go get x/pad', 'npm i a && npm i b', 'cargo install pad'].map(of),
    ).toEqual([1, 1, 1, 2, 1]);
  });
});

describe('without a trial', () => {
  const trials = () => app.as.member.ok('source.trial_list', { product_id, limit: 50 });

  test('asks for one of each agent, once a month and once for a release', async () => {
    machine.ends(good);
    const before = machine.ran.length;
    await worker.add(kind, { org_id, product_id });
    // This job, and the two enabled agents that it asked for (Cursor is disabled by default).
    expect(await work()).toEqual(['done', 'done', 'done']);
    const { items } = await trials();
    expect(items.map(({ agent }) => agent).sort()).toEqual(['claude-code', 'codex']);
    expect(items.map(({ result }) => result)).toEqual(['succeeded', 'succeeded']);
    const ran = machine.ran.slice(before).map(({ trial_id }) => trial_id);
    expect(ran.sort()).toEqual(items.map(({ id }) => id).sort());
    // The same job comes again.
    await worker.add(kind, { org_id, product_id });
    expect(await work()).toEqual(['done']);
    expect((await trials()).items).toHaveLength(2);

    await worker.add(kind, { org_id, product_id, release_tag: 'v2.0.0' });
    expect(await work()).toHaveLength(3);
    expect((await trials()).items.filter(({ release_tag }) => release_tag === 'v2.0.0')).toHaveLength(2);
  });

  test('asks for none where nothing could be checked', async () => {
    await asPlatform(app, (trx) =>
      sql`delete from install_paths where product_id = ${product_id}`.execute(trx),
    );
    await worker.add(kind, { org_id, product_id });
    expect(await work()).toEqual(['done']);
    expect((await trials()).items).toEqual([]);
  });
});

describe('the machine', () => {
  test('that a platform does not have ends the trial with that reason', async () => {
    bare = await createTestWorker(app);
    const id = await ask();
    expect(outcomes(await bare.work(), kind)).toEqual(['done']);
    await bare.close();
    expect(await read(id)).toMatchObject({ failed_reason: 'The platform has no machine for trials.' });
  });

  test('that a platform does not have is asked for nothing by the month or a release', async () => {
    bare = await createTestWorker(app);
    await bare.add(kind, { org_id, product_id, release_tag: 'v3.0.0' });
    expect(outcomes(await bare.work(), kind)).toEqual(['done']);
    await bare.close();
    expect((await app.as.member.ok('source.trial_list', { product_id, limit: 50 })).items).toEqual([]);
  });

  test('that is out of reach is tried again, and then the trial says so', async () => {
    machine.ends(new Error('connect ENOENT /var/run/docker.sock'));
    const id = await ask();
    const ends: string[] = [];
    for (let turn = 0; turn < 40 && !ends.includes('failed'); turn += 1) {
      ends.push(...(await work()));
      app.clock.advance(6 * 3_600_000);
    }
    expect(ends.length).toBeGreaterThan(1);
    expect(ends[0]).toBe('tried_again');
    expect(ends.at(-1)).toBe('failed');
    expect(await app.find('agent_trials', id)).toMatchObject({
      finished_at: expect.any(Date),
      result: null,
      failed_reason: 'The machine for trials could not be reached.',
    });
  });
});

// The last one: by then the people of the sample are signed out.
test('comes on the first of the month by itself', async () => {
  await asPlatform(app, (trx) =>
    sql`update products set state = 'planned' where id = ${product_id}`.execute(trx),
  );
  app.clock.set('2027-02-01T01:59:00Z');
  await drive(app, worker.tick());
  app.clock.set('2027-02-01T02:01:00Z');
  await drive(app, worker.tick());
  const { rows } = await asPlatform(app, (trx) =>
    sql`select id from agent_trials where product_id = ${product_id}`.execute(trx),
  );
  expect(rows).toHaveLength(2);
});
