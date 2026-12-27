/**
 * What every engine has to do, and the engine that a test tells what to answer. Chapter 10 section 4.2.
 *
 *   describeEngine(engine, {
 *     by: 'browser',
 *     question,
 *     new_conversation: '...tree...', answering: '...', finished: '...', sources_open: '...', limited: '...',
 *     answer: { text, model_name, searched, sources },
 *   });
 *
 * The pages are real ones with every name of an account taken out, as `browser.read` gives them.
 */
import { createTestClock } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { SeenPage, WorkingSession } from '../../src/reading/index.ts';
import type { AnswerEngine, Answered, AskedAnswer, Question } from '../../src/sampling/engine.ts';

export type ScriptedEnginePage = string | Pick<SeenPage, 'text' | 'wall'>;

export interface AskedOnce {
  readonly answer: AskedAnswer;
  /** The arguments of each prompt that was typed. */
  readonly typed: readonly Parameters<WorkingSession['submit']>[0][];
  /** The steps, in their order. */
  readonly steps: readonly Parameters<WorkingSession['read']>[0][];
  /** The files that were kept, by name. */
  readonly kept: ReadonlyMap<string, string>;
}

/** Asks an engine once over pages that follow one another, of which the last one stays. No test waits. */
export async function askOverPages(
  engine: AnswerEngine,
  question: Question,
  pages: readonly ScriptedEnginePage[],
): Promise<AskedOnce> {
  if (engine.access !== 'browser') throw new Error(`${engine.key} is asked by an API`);
  const clock = createTestClock();
  const typed: Parameters<WorkingSession['submit']>[0][] = [];
  const steps: Parameters<WorkingSession['read']>[0][] = [];
  const kept = new Map<string, string>();
  const session: WorkingSession = {
    id: 'session',
    async read(step) {
      const page = pages[Math.min(steps.length, pages.length - 1)] ?? '';
      steps.push(step);
      const { text, wall } = typeof page === 'string' ? { text: page, wall: null } : page;
      const url = 'https://engine.example/';
      return { url, text, wall, is_cut: false, step: steps.length };
    },
    capture: async (name) => `captures/${name}.png`,
    async submit(asked) {
      typed.push(asked);
      return true;
    },
    askPerson: () => Promise.reject(new Error('An engine asks no person')),
  };
  const asking = engine.ask(question, {
    session,
    clock,
    signal: new AbortController().signal,
    async keep(name, body) {
      kept.set(name, body);
      return name;
    },
  });
  let isOver = false;
  const over = () => {
    isOver = true;
  };
  asking.then(over, over);
  while (!isOver) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!isOver) clock.advance(1_000);
  }
  return { answer: await asking, typed, steps, kept };
}

export type EngineCases =
  | {
      readonly by: 'browser';
      readonly question: Question;
      readonly new_conversation: string;
      readonly answering: string;
      readonly finished: string;
      /** Where the list of sources is opened by a step of its own. */
      readonly sources_open?: string;
      readonly limited: string;
      readonly answer: Partial<Answered>;
    }
  | {
      readonly by: 'api';
      readonly question: Question;
      /** The recorded answer, with every secret taken out. */
      readonly came: unknown;
      readonly request: { readonly method: string; readonly args: Readonly<Record<string, unknown>> };
      readonly answer: Partial<Answered>;
    };

export function describeEngine(engine: AnswerEngine, cases: EngineCases): void {
  const { question, answer } = cases;
  describe(`${engine.key} by the ${engine.access}`, () => {
    if (cases.by === 'api') {
      const ask = async (came: unknown) => {
        if (engine.access !== 'api') throw new Error(`${engine.key} is asked in a browser`);
        const calls: unknown[] = [];
        const answered = await engine.ask(question, {
          clock: createTestClock(),
          signal: new AbortController().signal,
          keep: async (name) => name,
          async call(method, args) {
            calls.push({ method, args });
            return came;
          },
        });
        return { answered, calls };
      };
      test('asks with search on, and reads the answer', async () => {
        const { answered, calls } = await ask(cases.came);
        expect(calls).toEqual([cases.request]);
        expect(answered).toMatchObject(answer);
      });
      test('an answer of another form is a failed run', async () => {
        expect((await ask({ of: 'another form' })).answered).toMatchObject({ failed: 'interface_changed' });
      });
      return;
    }
    const { new_conversation, answering, finished, sources_open, limited } = cases;
    const last = sources_open === undefined ? [finished] : [finished, sources_open];
    test('types the prompt exactly and once, waits for the end, and reads the answer with its sources', async () => {
      const asked = await askOverPages(engine, question, [new_conversation, answering, ...last]);
      expect(asked.answer).toMatchObject(answer);
      expect(asked.typed.map(({ fields }) => fields.map(({ value }) => value))).toEqual(
        asked.typed.length === 0 ? [] : [[question.prompt]],
      );
      expect(asked.steps[0]).toMatchObject({ kind: 'open', address: expect.stringMatching(/^https:/) });
      const { answer: got } = asked;
      if ('failed' in got) return;
      expect(got.sources.map(({ position }) => position)).toEqual(got.sources.map((_, at) => at + 1));
      expect(asked.kept.get('answer.txt')).toBe(got.text);
    });
    test('an answer that does not end is a failed run', async () => {
      const { answer: got } = await askOverPages(engine, question, [new_conversation, answering]);
      expect(got).toMatchObject({ failed: 'timeout' });
    });
    test('its limit is told apart from an answer', async () => {
      const { answer: got } = await askOverPages(engine, question, [new_conversation, limited]);
      expect(got).toMatchObject({ failed: 'rate_limited' });
    });
    test('a page that it does not know is a failed run, and nothing is typed there', async () => {
      const asked = await askOverPages(engine, question, ['document "Another design"']);
      expect(asked).toMatchObject({ answer: { failed: 'interface_changed' }, typed: [] });
    });
    test('another model than that of the round is a failed run', async () => {
      const other = { ...question, model_name: 'A model that is not there' };
      const { answer: got } = await askOverPages(engine, other, [new_conversation, answering, ...last]);
      if (answer.model_name) expect(got).toMatchObject({ failed: 'setting_mismatch' });
      else expect(got).not.toMatchObject({ failed: 'setting_mismatch' });
    });
  });
}

/** An engine whose answers a test gives, for the jobs that ask one. `asked` holds each question. */
export function createFakeEngine(
  key: AnswerEngine['key'],
  answer: (question: Question) => AskedAnswer,
): AnswerEngine & { readonly asked: readonly Question[] } {
  const asked: Question[] = [];
  return {
    key,
    version: 'fake',
    access: 'browser',
    asked,
    async ask(question) {
      asked.push(question);
      return answer(question);
    },
  };
}
