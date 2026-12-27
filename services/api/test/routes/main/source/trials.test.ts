import { codonic, people } from '@superseo/api/testing';
import { trialAgentsSettingSchema } from '@superseo/api-contract/ops/main/source';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAgentTrial } from '@superseo/testing/builders/search_answers';
import { buildInstallPath } from '@superseo/testing/builders/stores_oss';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startingAgents } from '../../../../src/domain/sources/index.ts';
import { agentWith, buildTrialAgents, createSourceWorld, type SourceWorld } from './world.ts';

const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
let app: SourceWorld['app'];
beforeAll(async () => {
  app = (await createSourceWorld()).app;
});
afterAll(() => app.close());

const start = (input: object) => app.as.member.ok('source.trial_start', input as never);
const refused = (input: object) => app.as.member.refused('source.trial_start', input);
const agent = 'claude-code';
const check_command = 'pad --version';
const newProduct = async (name = 'Pad') => {
  const { id } = await buildProduct(app.build, { org_id, name });
  const site = await buildProductSource(app.build, { org_id, product_id: id, url: 'https://pad.dev' });
  return { product_id: id, site_id: site.id };
};

describe('source.trial_start', () => {
  test('has the starting three, until the platform keeps a list of its own', async () => {
    const { product_id } = await newProduct();
    const ask = (key: string) =>
      app.as.member.call('source.trial_start', { product_id, agent: key, check_command: 'pad --version' });
    for (const { key, name } of [
      { key: 'claude-code', name: 'Claude Code' },
      { key: 'codex', name: 'Codex' },
      { key: 'cursor', name: 'Cursor' },
    ]) {
      expect(await ask(key)).toMatchObject({
        would: { what: expect.stringMatching(`^Has ${name} install`) },
      });
    }
    expect(trialAgentsSettingSchema.safeParse(startingAgents).error).toBeUndefined();
    expect(await refused({ product_id, agent: 'someone' })).toMatchObject({
      next: { text: 'One of claude-code, codex, cursor.' },
    });
    await buildTrialAgents(app);
    for (const unknown of ['codex', 'someone']) {
      expect(await refused({ product_id, agent: unknown })).toMatchObject({
        reason: 'invalid',
        field: 'agent',
        next: { text: 'One of claude-code, cursor.' },
      });
    }
  });

  test('knows the one command that decides, or asks for it', async () => {
    const { product_id } = await newProduct();
    expect(await refused({ product_id, agent })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.install_save' },
    });
    const path = (values: object) => buildInstallPath(app.build, { org_id, product_id, ...values });
    await path({ kind: 'npm', state: 'live', check_command: 'pad --version' });
    await path({ kind: 'winget', check_command: 'pad.exe --version', created_at: app.build.at(60_000) });
    await path({ kind: 'pypi', state: 'live', created_at: app.build.at(120_000) });
    const trial = await start({ product_id, agent });
    expect(trial.check_command, 'of a path that works').toBe('pad --version');
    expect(await app.as.viewer.ok('source.trial_get', { trial_id: trial.id })).toEqual(trial);
    const own = await start({ product_id, agent: 'cursor', check_command: 'pad open a.txt' });
    expect((await app.find('agent_trials', own.id))?.check_command).toBe('pad open a.txt');
  });

  test('says first what it costs, and then queues the trial', async () => {
    const { product_id } = await newProduct();
    const ask = () => app.as.member.call('source.trial_start', { product_id, agent, check_command });
    expect(await ask()).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Has Claude Code install Pad from its public documentation, with no person. It costs $2.00 at most.',
        cost_micros: 2_000_000,
      },
    });
    const at = app.build.at();
    const past = (cost_micros: number, more: object = {}) =>
      buildAgentTrial(app.build, {
        org_id,
        product_id,
        result: 'succeeded',
        started_at: at,
        finished_at: at,
        cost_micros,
        ...more,
      });
    await past(300_000);
    await past(900_000);
    await past(500_000);
    await past(1_900_000, { agent: 'cursor' });
    await past(50_000, { result: null, failed_reason: 'The container did not start' });
    expect(await ask()).toMatchObject({
      would: {
        what: expect.stringContaining('It costs about $0.50, by the last 3, and $2.00 at most.'),
        cost_micros: 500_000,
      },
    });

    const trial = await start({ product_id, agent, release_tag: 'v0.9.0', check_command });
    expect(trial).toMatchObject({
      product_id,
      kind: 'install',
      agent,
      model: 'model-a',
      image: 'node:22',
      instruction: 'Install Pad and do its first task. Use only the public documentation at https://pad.dev.',
      check_command,
      release_tag: 'v0.9.0',
      state: 'queued',
      result: null,
      stopped_at: null,
      transcript_file_id: null,
      asked: { by: { id: people.lin.membershipId } },
      cost_micros: 0,
    });
    expect(app.fakes.jobs.of('trial.run').at(-1)).toMatchObject({
      payload: { org_id, product_id, trial_id: trial.id },
    });
    expect(await refused({ product_id, agent, check_command })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.trial_get' },
    });
    expect(await start({ product_id, agent: 'cursor', check_command }), 'another agent').toMatchObject({
      state: 'queued',
    });
  });

  test('takes the documents before the repository and the site, or the source that is named', async () => {
    const { product_id, site_id } = await newProduct();
    const of = { org_id, product_id };
    const repository = 'codonic/pad';
    await buildProductSource(app.build, { ...of, kind: 'repository', url: null, repository });
    const started = async (input: object = {}) => {
      const trial = await start({ product_id, agent, check_command, ...input });
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.deleteFrom('agent_trials').where('id', '=', trial.id).execute(),
      );
      return trial.instruction;
    };
    expect(await started()).toContain('at https://github.com/codonic/pad.');
    await buildProductSource(app.build, { ...of, kind: 'documents', url: 'https://docs.pad.dev' });
    expect(await started()).toContain('at https://docs.pad.dev.');
    expect(await started({ source_id: site_id })).toContain('at https://pad.dev.');
    const other = await newProduct();
    expect(await refused({ product_id, agent, source_id: other.site_id })).toMatchObject({
      reason: 'invalid',
      field: 'source_id',
    });
    const bare = (await buildProduct(app.build, { org_id })).id;
    expect(await refused({ product_id: bare, agent })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.add' },
    });
  });

  test('a trial of the kind pick is told a task that does not name the product', async () => {
    const { product_id, site_id } = await newProduct();
    const pick = { product_id, agent, kind: 'pick' } as const;
    expect(await refused(pick)).toMatchObject({ field: 'task' });
    expect(await refused({ ...pick, task: 'Open a large file with pad.' })).toMatchObject({ field: 'task' });
    const task = 'Open a file of 4 GB on a notepad of your choice.';
    expect(await refused({ ...pick, task, source_id: site_id })).toMatchObject({ field: 'source_id' });
    expect(await refused({ product_id, agent, task })).toMatchObject({ field: 'task' });
    expect(await app.as.member.call('source.trial_start', { ...pick, task })).toMatchObject({
      would: { what: expect.stringMatching(/^Gives Claude Code a task that Pad solves/) },
    });
    expect(await refused({ ...pick, task, check_command })).toMatchObject({ field: 'check_command' });
    expect(await start({ ...pick, task })).toMatchObject({
      kind: 'pick',
      instruction: task,
      check_command: null,
    });
  });
});

describe('source.trial_list and source.trial_get', () => {
  test('shows each result with the place it stopped, newest first, in pages', async () => {
    const { product_id } = await newProduct();
    const made = async (minutes: number, values: object) =>
      (
        await buildAgentTrial(app.build, {
          org_id,
          product_id,
          created_at: app.build.at(minutes * 60_000),
          ...values,
        })
      ).id;
    const started_at = app.build.at();
    const ended = { started_at, finished_at: app.build.at(60_000), duration_ms: 60_000 };
    const stopped = await made(1, {
      ...ended,
      result: 'stopped',
      stopped_at: 'npm asked for a licence key',
      cost_micros: 420_000,
    });
    const picked = await made(2, { ...ended, result: 'picked_other', agent: 'cursor' });
    const failed = await made(3, { ...ended, failed_reason: 'The container did not start' });
    const running = await made(4, { started_at });
    const waiting = await made(5, {});
    const list = (input: object) => app.as.viewer.ok('source.trial_list', { product_id, ...input });
    const idsOf = ({ items }: Awaited<ReturnType<typeof list>>) => items.map(({ id }) => id);
    const first = await list({ limit: 3 });
    expect(first.items.map(({ id, state }) => [id, state])).toEqual([
      [waiting, 'queued'],
      [running, 'running'],
      [failed, 'failed'],
    ]);
    expect(idsOf(await list({ limit: 3, cursor: first.next_cursor }))).toEqual([picked, stopped]);
    expect(idsOf(await list({ states: ['failed', 'running'] }))).toEqual([running, failed]);
    expect(idsOf(await list({ results: ['stopped'] }))).toEqual([stopped]);
    expect(idsOf(await list({ kind: 'pick' }))).toEqual([picked]);
    expect(idsOf(await list({ agent: 'cursor' }))).toEqual([picked]);

    expect(await app.as.viewer.ok('source.trial_get', { trial_id: stopped })).toMatchObject({
      state: 'finished',
      result: 'stopped',
      stopped_at: 'npm asked for a licence key',
      failed_reason: null,
      asked: { by: null },
      duration_ms: 60_000,
      cost_micros: 420_000,
    });
    expect(await app.as.viewer.refused('source.trial_get', { trial_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const other = await newProduct();
    const lister = await agentWith(app, other.product_id, 'source.trial_list');
    expect((await lister.ok('source.trial_list', {})).items).toEqual([]);
    const getter = await agentWith(app, other.product_id, 'source.trial_get');
    expect(await getter.refused('source.trial_get', { trial_id: stopped })).toMatchObject({
      reason: 'scope',
    });
  });
});
