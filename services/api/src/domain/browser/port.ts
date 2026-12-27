/**
 * The port `browser`: commands to the broker of a session, what a runner is told outside one, and the fetcher.
 * Chapter 04 section 7. It is the same in every process: a question goes over Redis to the process that holds
 * the broker's socket (`brokers.ts`), and that one is served by `src/browser/plugin.ts`.
 */
import { lookup } from 'node:dns/promises';
import { refuse } from '@superseo/api-contract/ops';
import type { BrowserPort, PortCall } from '@superseo/api-contract/ports';
import {
  brokerAsks,
  type CommandName,
  commands,
  FaultError,
  NoAnswerError,
  type RunnerMessage,
} from '@superseo/browser-protocol';
import { createOutsideFetch } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { definePort, laterPort, type Parts } from '../../wiring/define.ts';
import { notOnAdmin } from '../../wiring/unbuilt.ts';
import { type BrokerKeys, brokerKeysOf } from './broker-keys.ts';
import { type BrokerPlace, type Brokers, createBrokers, NoBrokerError, placeOf } from './brokers.ts';
import type { BrowserDoor, MachineDoor, SignInDoor } from './door.ts';
import { createPageFetcher } from './fetcher.ts';
import { endOf } from './settling.ts';

/** What the operations and the jobs have of the port beside `command`. */
export interface WholeBrowserPort extends BrowserPort<Trx>, BrowserDoor, MachineDoor, SignInDoor {
  /**
   * Has the sessions of the organization looked at at once: one that waits is placed, one that is closing is
   * told so, the gate follows the hand-off. Call it when the transaction is over. Without it an event of the
   * organization does the same as soon as it is handed on, and the clock does it within seconds.
   */
  wake(orgId: string): Promise<void>;
  readonly brokers: Brokers;
}

/** The platform's own hosts, which no browser and no fetch of it ever opens. */
export const platformHostsOf = (config: Parts['config']): string[] => {
  const { APP_ORIGIN, API_ORIGIN, ADMIN_ORIGIN, ADMIN_API_ORIGIN, RUNNER_ORIGIN } = config.values;
  return [
    ...new Set(
      [APP_ORIGIN, API_ORIGIN, ADMIN_ORIGIN, ADMIN_API_ORIGIN, RUNNER_ORIGIN].map(
        (origin) => new URL(origin).hostname,
      ),
    ),
  ];
};

/** What was removed is gone on the platform already. The machine deletes its part now, or when it is back. */
const removals: readonly RunnerMessage['kind'][] = ['vault_remove', 'profile_reset', 'recording_delete'];

/** What a broker answers instead of what was asked for, as a refusal of the operation that asked. */
function refusalOf(error: unknown): unknown {
  if (error instanceof NoBrokerError) {
    return refuse.state(
      'without its browser',
      'The machine that runs it is not connected now. Try again in a minute, or look whether the session goes on.',
      'browser.session_get',
    );
  }
  if (error instanceof NoAnswerError) {
    return refuse.state(
      'busy',
      'The browser did not answer in time. Look at the page again before you go on: the step may have been done.',
      'browser.read',
    );
  }
  if (!(error instanceof FaultError)) return error;
  const { code, message, retry_at } = error.fault;
  switch (code) {
    case 'limit':
      return refuse.limit(message, retry_at === null ? undefined : new Date(retry_at));
    case 'blocked':
      return refuse.guardrail('allow_list', message);
    case 'invalid':
    case 'failed':
      return new Error(`The broker answered: ${message}`);
    case 'no_session':
      return refuse.state('over', 'The browser of this session is gone.', 'browser.session_get');
    default:
      return refuse.state('held', message, 'browser.session_get');
  }
}

/** What the broker is spared: a write that was done, and one whose end nobody knows, is not pressed again. */
async function answerOf(
  call: PortCall<Trx>,
  sessionId: string,
  once: string,
): Promise<{ readonly answer: Readonly<Record<string, unknown>> } | { readonly again: boolean }> {
  const before = await endOf(call.trx, call.orgId ?? '', sessionId, once);
  if (before === null) return { again: false };
  switch (before.is) {
    case 'done':
      return { answer: { outcome: 'done', url: before.url, step: before.step } };
    case 'not_sent':
      return { again: true };
    case 'unknown':
      return {
        answer: {
          outcome: 'hand_off',
          reason: 'outside_payload',
          detail:
            'It was pressed before, and its end is not known. Look on the site whether it is there already.',
          origin: URL.parse(before.address ?? '')?.origin ?? null,
          was_pressed: true,
        },
      };
  }
}

export interface BrowserPortOptions {
  /** In the place of the configuration's. */
  readonly brokerKeys?: readonly BrokerKeys[];
}

export function createBrowserPort(parts: Parts, options: BrowserPortOptions = {}): WholeBrowserPort {
  const brokers = createBrokers(parts);
  const platform_hosts = platformHostsOf(parts.config);
  const keys = options.brokerKeys ?? brokerKeysOf(parts.config);

  async function sessionOf(call: PortCall<Trx>, id: string, command: CommandName): Promise<BrokerPlace> {
    const session = await call.trx
      .selectFrom('browser_sessions')
      .select(['state', 'runner_id'])
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', id)
      .executeTakeFirst();
    if (session === undefined) throw refuse.notFound('browser session');
    const { state } = session;
    if (state !== 'running' && !(command === 'frame' && state === 'handoff')) {
      throw refuse.state(state, 'Only a session that runs takes a step.', 'browser.session_get');
    }
    return placeOf(session.runner_id);
  }

  return {
    fetch: createPageFetcher({
      fetch: parts.outside ?? createOutsideFetch(),
      resolve: async (host) => (await lookup(host, { all: true })).map(({ address }) => address),
      clock: parts.clock,
      rates: laterPort(parts, 'rates'),
      platform_hosts,
    }),
    platform_hosts,
    sealing_keys: keys.map(({ sealing }) => sealing),
    brokers,
    wake: (orgId) => brokers.wake(orgId),

    async command(call, { session_id, command, args }) {
      if (!Object.hasOwn(commands, command)) throw new Error(`There is no command ${command}`);
      const name = command as CommandName;
      const place = await sessionOf(call, session_id, name);
      let asked: unknown = brokerAsks[name].args.parse({ ...args, session_id });
      if (name === 'act') {
        const said = await answerOf(call, session_id, commands.act.args.parse(args).once);
        if ('answer' in said) return said.answer;
        asked = brokerAsks.act.args.parse({ ...args, session_id, again: said.again });
      }
      try {
        return (await brokers.ask(place, name, asked as never)) as Readonly<Record<string, unknown>>;
      } catch (error) {
        throw refusalOf(error);
      }
    },

    async lookAtSignIn(call, sessionId) {
      const session = await call.trx
        .selectFrom('browser_sessions')
        .select('runner_id')
        .where('org_id', '=', call.orgId ?? '')
        .where('id', '=', sessionId)
        .executeTakeFirst();
      if (session === undefined) throw refuse.notFound('browser session');
      try {
        return await brokers.ask(placeOf(session.runner_id), 'sign_in_look', { session_id: sessionId });
      } catch (error) {
        throw refusalOf(error);
      }
    },

    async tellRunner(call, runnerId, message: RunnerMessage) {
      if (runnerId !== null) {
        const runner = await call.trx
          .selectFrom('runners')
          .select('id')
          .where('org_id', '=', call.orgId ?? '')
          .where('id', '=', runnerId)
          .where('state', '=', 'enrolled')
          .executeTakeFirst();
        if (runner === undefined) return false;
      }
      const { kind, ...args } = message;
      try {
        await brokers.ask(placeOf(runnerId), kind, args as never, { waits_ms: 10_000, grace_ms: 0 });
        return true;
      } catch (error) {
        if (error instanceof NoBrokerError || error instanceof NoAnswerError) return false;
        // A machine that cannot delete something may not keep the platform from it: the key and the row go. What
        // it still holds is named again in its next dial-in, and deleted then.
        if (error instanceof FaultError && removals.includes(kind)) {
          parts.log.warn({ kind, runner_id: runnerId, error }, 'A machine did not delete what was removed');
          return false;
        }
        throw refusalOf(error);
      }
    },
  };
}

export default definePort(['browser'], (parts) => ({
  // No admin route reaches a session, a profile or a recording (24 section 10).
  browser: parts.server === 'admin' ? notOnAdmin('browser') : createBrowserPort(parts),
}));
