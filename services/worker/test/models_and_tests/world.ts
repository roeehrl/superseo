/** What the tests of the suites share: the keys of the providers, the layers of a release, and suites. */
import { loadDefinitions } from '@superseo/agents/load';
import { agentSeed } from '@superseo/agents/seed';
import type { TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { AdminInput } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import type { TestWorker } from '../../src/testing.ts';

export type SavedCase = AdminInput<'evaluation.case_save'>['case'];
export type Task = AdminInput<'evaluation.case_save'>['task'];
type End = Awaited<ReturnType<TestWorker['work']>>[number];

export const asPlatform = <T>(app: TestApp, work: (trx: Trx) => Promise<T>): Promise<T> =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, work);

export async function prepare(app: TestApp): Promise<void> {
  for (const provider of ['anthropic', 'gemini'] as const) {
    await app.staff.owner.ok('provider.key_set', { provider, key: `key-of-${provider}` });
  }
  await asPlatform(app, agentSeed(await loadDefinitions()));
}

export const oneCase = (key: string, more: Partial<SavedCase> = {}): SavedCase => ({
  key,
  input: { job: `Sort the reply ${key}.` },
  graders: [{ kind: 'code', check: 'equals', path: 'kind', value: 'interested' }],
  came_from: 'by_hand',
  ...more,
});

export const saveCase = (app: TestApp, task: Task, one: SavedCase) =>
  app.staff.owner.ok('evaluation.case_save', { task, case: one });

export const outcomes = (ends: readonly End[], kind: string) =>
  ends.filter((end) => end.kind === kind).map(({ outcome }) => outcome);

/** Everything the two providers were asked for a task. */
export const asked = (app: TestApp, task: string) =>
  [app.fakes.providers.anthropic, app.fakes.providers.gemini].flatMap((one) => one.asked(task));

export type Script = Parameters<TestApp['fakes']['providers']['anthropic']['script']>[1];
export function script(app: TestApp, task: string, ...answers: [Script, ...Script[]]): void {
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.script(task, ...answers);
  }
}
export function forget(app: TestApp): void {
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) provider.reset();
}
export const systemText = (request: { readonly system: readonly { readonly text: string }[] } | undefined) =>
  (request?.system ?? []).map(({ text }) => text).join('\n');

/** Gives the worker the last job of a kind that an operation queued, as the queue would, and works. */
export async function takeUp(app: TestApp, worker: TestWorker, kind: JobKind): Promise<string[]> {
  const job = app.fakes.jobs.of(kind).at(-1);
  if (job === undefined) throw new Error(`Nobody queued ${kind}`);
  await worker.add(kind, job.payload);
  return work(app, worker, kind);
}

/** Moves the clock on whenever a job waits for it, as between two tries of a call, until all is done. */
export async function drive<T>(app: TestApp, running: Promise<T>): Promise<T> {
  let isOver = false;
  const over = () => {
    isOver = true;
  };
  running.then(over, over);
  while (!isOver) {
    for (let turn = 0; turn < 20 && !isOver; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (!isOver && app.clock.waiting > 0) await app.clock.advance(250);
  }
  return running;
}

/** Works, and answers how the jobs of a kind ended. */
export const work = async (app: TestApp, worker: TestWorker, kind: JobKind): Promise<string[]> =>
  outcomes(await drive(app, worker.work()), kind);

/** What the Sorter answers, in the shape that is asked of it. */
export const sortedAs = (kind: 'interested' | 'not_now') => ({
  output: {
    kind,
    detail: null,
    between: [],
    confidence: 0.9,
    words: { quote: 'Tell me more', from: 'reply', source: 'a mail', read_at: '2027-01-12T09:00:00.000Z' },
    return_date: null,
    later_date: null,
    named_colleague: null,
    is_complaint: false,
    is_hostile: false,
  },
});
