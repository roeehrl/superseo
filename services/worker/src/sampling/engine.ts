/**
 * How an answer engine is asked. Chapter 10 sections 4.1 to 4.3, chapter 15 section 8.1. An engine is one file,
 * `engines/<key>.ts`, or `engines/<key>.api.ts` for its stand-in by an API, with one default export. It says only what
 * its own page looks like: the conversation, the settings, the typing, the wait and the files are here.
 *
 *   export default browserEngine({ key: 'perplexity', version: '1', start, field, control, setting, isDone, read });
 *
 * An engine fails with one of the reasons of `samples.failed_reason`, and declines to answer as an answer.
 */
import type { AnswerEngine as EngineKey } from '@superseo/api-contract/manifest/metrics';
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainInput } from '@superseo/api-contract/ops';
import type { Clock } from '@superseo/api-contract/primitives';
import { ConnectorError } from '@superseo/connectors';
import { readWhole, type SeenPage, type WorkingSession } from '../reading/index.ts';

export type FailedReason = (typeof answerSampling.failed_run_reasons)[number];

export interface Question {
  /** Typed exactly. */
  readonly prompt: string;
  /** Such as `de`, and `DE`. */
  readonly language: string;
  readonly country: string;
  /** The model that the round began with. Null: none was seen yet, and the one that answers is told. */
  readonly model_name: string | null;
  /** The run's own key: the prompt is typed once under it in one session. */
  readonly key: string;
}

export interface Source {
  readonly url: string;
  readonly title: string;
  /** Its place in the engine's own order, from 1. */
  readonly position: number;
  /** The answer points to it. False: it stands in the list alone. */
  readonly cited: boolean;
}

export interface Answered {
  readonly text: string;
  readonly model_name: string | null;
  readonly searched: 'yes' | 'no' | 'unknown';
  /** What it searched for, where it shows that. */
  readonly fanout_queries: readonly string[];
  readonly sources: readonly Source[];
}
export interface KeptAnswer extends Answered {
  readonly screenshot_key: string | null;
  /** The page as an accessibility tree, or the answer of the API as it came. */
  readonly tree_key: string;
  /** The full text of the answer, which stays as long as the product. */
  readonly raw_key: string;
  readonly duration_ms: number;
}
export type AskedAnswer = KeptAnswer | { readonly failed: FailedReason; readonly detail: string };

export interface Through {
  readonly clock: Clock;
  readonly signal: AbortSignal;
  /** Stores a file of this run and answers its key. */
  keep(name: string, body: string, content_type: string): Promise<string>;
}
export interface ThroughBrowser extends Through {
  readonly session: WorkingSession;
}
export interface ThroughApi extends Through {
  /** One read of the provider, through the connector that holds the key, the pace and the budget. */
  call(method: string, args: Readonly<Record<string, unknown>>): Promise<unknown>;
}

export type AnswerEngine =
  | {
      readonly key: EngineKey;
      /** Told apart in the rows: a new one when the way of reading changes. */
      readonly version: string;
      readonly access: 'browser';
      ask(question: Question, through: ThroughBrowser): Promise<AskedAnswer>;
    }
  | {
      readonly key: EngineKey;
      readonly version: string;
      readonly access: 'api';
      ask(question: Question, through: ThroughApi): Promise<AskedAnswer>;
    };

const failed = (reason: FailedReason, detail: string): AskedAnswer => ({ failed: reason, detail });

/* ------------------------------------------------------------------------------------- by the browser */

export interface BrowserEngine {
  readonly key: EngineKey;
  readonly version: string;
  /** The address of a new conversation, in the temporary mode where the engine has one. */
  start(question: Question): string;
  /** The field and the control of the prompt. Null: the address asks already, as that of a results page does. */
  readonly types: { readonly field: string; readonly control: string } | null;
  /** The settings that the page shows. Null: this is not the page that the adapter knows. */
  setting(page: string): { readonly model_name: string | null } | null;
  /** The engine's own words for "too many", which are no answer. */
  isLimited(page: string): boolean;
  /** The answer stands there whole. */
  isDone(page: string): boolean;
  /** The step that opens the list of sources. Null: it stands open, or there is none. */
  openSources(page: string): MainInput<'browser.read'>['step'] | null;
  /** Reads the finished answer. Null: it is not where the adapter looks for it. */
  read(page: string): Omit<Answered, 'model_name'> | null;
}

const looksEveryMs = 5_000;
const mostMs = answerSampling.run_timeout_seconds * 1_000;

const failedWall = ({ wall }: SeenPage): AskedAnswer | null => {
  if (wall === null) return null;
  return wall === 'sign_in' || wall === 'code'
    ? failed('signed_out', 'The engine asks for a sign-in')
    : failed('challenged', `The engine shows a ${wall.replace('_', ' ')} first`);
};

/** One conversation: a new one, its settings, the prompt, the end of the answer, its sources, and nothing more. */
export function browserEngine(engine: BrowserEngine): AnswerEngine {
  const { key, version, types } = engine;
  return {
    key,
    version,
    access: 'browser',
    async ask(question, { session, clock, signal, keep }) {
      const unknown = failed('interface_changed', 'The page is not the one that this adapter knows');
      const first = await session.read({ kind: 'open', address: engine.start(question) });
      const wall = failedWall(first);
      if (wall !== null) return wall;
      if (engine.isLimited(first.text))
        return failed('rate_limited', 'The engine says that it was asked too much');
      const before = engine.setting(first.text);
      if (before === null) return unknown;
      const isOther = (name: string | null) =>
        question.model_name !== null && name !== null && name !== question.model_name;
      if (isOther(before.model_name)) {
        return failed('setting_mismatch', `It shows ${before.model_name} and not ${question.model_name}`);
      }

      const asked_at = clock.now().getTime();
      if (types !== null) {
        const isTyped = await session.submit({
          once: `${question.key}:${session.id}`,
          address: first.url,
          fields: [{ name: types.field, value: question.prompt }],
          control: types.control,
        });
        if (!isTyped) return failed('challenged', 'The engine asks for a person before it takes the prompt');
      }
      let page = types === null ? first : await session.read();
      for (;;) {
        const stops = failedWall(page);
        if (stops !== null) return stops;
        if (engine.isLimited(page.text)) return failed('rate_limited', 'The engine stopped at its limit');
        if (engine.isDone(page.text)) break;
        if (clock.now().getTime() - asked_at >= mostMs) {
          return failed('timeout', `It had not ended after ${answerSampling.run_timeout_seconds} seconds`);
        }
        await clock.wait(looksEveryMs, signal);
        page = await session.read();
      }
      const duration_ms = clock.now().getTime() - asked_at;
      const step = engine.openSources(page.text);
      if (step !== null) page = await session.read(step);
      page = await readWhole(session, page);
      const after = engine.setting(page.text);
      const read = after === null ? null : engine.read(page.text);
      if (after === null || read === null) return unknown;
      if (
        isOther(after.model_name) ||
        (before.model_name !== null && after.model_name !== before.model_name)
      ) {
        return failed('setting_mismatch', `${after.model_name ?? 'Another model'} answered`);
      }
      return {
        ...read,
        model_name: after.model_name,
        duration_ms,
        screenshot_key: await session.capture('answer'),
        tree_key: await keep('page.txt', page.text, 'text/plain; charset=utf-8'),
        raw_key: await keep('answer.txt', read.text, 'text/plain; charset=utf-8'),
      };
    },
  };
}

/* ---------------------------------------------------------------------------------------- by an API */

export interface ApiEngine {
  readonly key: EngineKey;
  readonly version: string;
  /** The call that asks with search switched on, and how its answer is read. Null: it has another form. */
  request(question: Question): { readonly method: string; readonly args: Readonly<Record<string, unknown>> };
  read(answer: unknown): Answered | null;
}

/** Only by a person's choice for that engine. Its answers are a series of their own. */
export function apiEngine(engine: ApiEngine): AnswerEngine {
  const { key, version } = engine;
  return {
    key,
    version,
    access: 'api',
    async ask(question, { call, clock, keep }) {
      const { method, args } = engine.request(question);
      const asked_at = clock.now().getTime();
      let came: unknown;
      try {
        came = await call(method, args);
      } catch (error) {
        if (!(error instanceof ConnectorError)) throw error;
        if (error.kind === 'rate_limited' || error.kind === 'quota_spent') {
          return failed('rate_limited', error.message);
        }
        if (error.kind === 'unavailable' || error.kind === 'timeout') return failed('timeout', error.message);
        if (error.kind === 'unexpected_answer') return failed('interface_changed', error.message);
        // A key that is wrong or missing is the connection's matter and no reading.
        throw error;
      }
      const duration_ms = clock.now().getTime() - asked_at;
      const tree_key = await keep('answer.json', JSON.stringify(came), 'application/json');
      const read = engine.read(came);
      if (read === null)
        return failed('interface_changed', 'The answer has a form that this adapter does not know');
      if (
        question.model_name !== null &&
        read.model_name !== null &&
        read.model_name !== question.model_name
      ) {
        return failed('setting_mismatch', `${read.model_name} answered and not ${question.model_name}`);
      }
      const raw_key = await keep('answer.txt', read.text, 'text/plain; charset=utf-8');
      return { ...read, duration_ms, screenshot_key: null, tree_key, raw_key };
    },
  };
}
