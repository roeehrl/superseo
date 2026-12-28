/** Codonic with the real adapters, over an outside that the test tells what to answer. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { JobEnd } from '../../src/runner.ts';
import { createTestWorker, type TestWorker } from '../../src/testing.ts';

export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;

export interface Asked {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  /** Read as JSON where it is that, and else the text of a form. */
  readonly body: unknown;
}
export type Answers = (asked: Asked) => Response | Promise<Response>;

export interface World {
  readonly app: TestApp;
  readonly worker: TestWorker;
  readonly asked: Asked[];
  /** From now on the outside answers this. */
  answer(answers: Answers): void;
  /** Works, and moves the clock on while a call waits by it for its next try. */
  workThrough(): Promise<JobEnd[]>;
  /** Queues what an operation queued last, as the queue of production would have it, and works. */
  workOn(kind: JobKind): Promise<JobEnd[]>;
  close(): Promise<void>;
}

const nobody: Answers = ({ url }) => {
  throw new TypeError(`Nobody answers at ${url}`);
};

export async function createWorld(): Promise<World> {
  const asked: Asked[] = [];
  let now = nobody;
  const app = await createTestApp({
    outside: async (input, init) => {
      const request = new Request(input, init);
      const text = await request.text();
      const one: Asked = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: text === '' ? null : /^[[{]/.test(text) ? JSON.parse(text) : text,
      };
      asked.push(one);
      return now(one);
    },
  });
  const worker = await createTestWorker(app);
  async function workThrough(): Promise<JobEnd[]> {
    let isOver = false;
    const ends = worker.work().finally(() => {
      isOver = true;
    });
    let seen = -1;
    let still = 0;
    while (!isOver) {
      await new Promise((resolve) => setImmediate(resolve));
      still = seen === asked.length ? still + 1 : 0;
      seen = asked.length;
      if (still >= 200 && app.clock.waiting > 0) {
        still = 0;
        await app.clock.advance(1_000);
      }
    }
    return ends;
  }
  return {
    app,
    worker,
    asked,
    answer(answers) {
      now = answers;
      asked.length = 0;
    },
    workThrough,
    async workOn(kind) {
      const job = app.fakes.jobs.of(kind).at(-1);
      if (job === undefined) throw new Error(`Nothing queued ${kind}`);
      await worker.add(kind, job.payload, { ...(job.key == null ? {} : { key: job.key }) });
      return workThrough();
    },
    async close() {
      await worker.close();
      await app.close();
    },
  };
}

export const outcomes = (ends: readonly JobEnd[], kind: JobKind) =>
  ends.filter((end) => end.kind === kind).map(({ outcome }) => outcome);
