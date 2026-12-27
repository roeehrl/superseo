/**
 * The live checks of the connectors (chapter 26 section 10, "Keeping recordings honest"): each night every provider is
 * asked with a test account, and the shape of its answer is compared with the recording's. It only reads.
 *
 * vitest.config.ts puts this file in the place of packages/connectors/src/core/suite.ts, so that each adapter's own
 * test file, with its recordings, is what is checked. Nothing of an adapter is written down a second time.
 *
 * The accounts are LIVE_CHECKS, a JSON object that is a secret of the environment "nightly":
 *
 *   { "<provider>": { "credential": {...}, "app": {...}, "connection": {...}, "reads": { "<read>": { <arguments> } } } }
 *
 * `credential`, `app` and `connection` have the form that the adapter's test file gives them. An argument "$ago:3d" is the
 * moment three days ago, and "$day:3d" its date. Sources that need no account are in public.json. A provider without an
 * account, and a read without arguments, are named as not checked.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { randomIds, systemClock } from '../../../packages/api-contract/src/primitives/index.ts';
import type {
  ConnectionFacts,
  Connector,
  Credential,
} from '../../../packages/connectors/src/core/adapter.ts';
import { createContext, createMintCache } from '../../../packages/connectors/src/core/context.ts';
import { ConnectorError } from '../../../packages/connectors/src/core/errors.ts';
import type { Exchange } from '../../../packages/connectors/src/core/exchange.ts';
import { createOutsideFetch } from '../../../packages/connectors/src/core/outside-fetch.ts';
import { type Recording, shapeDifferences } from '../../../packages/connectors/src/core/recording.ts';
import type { ConnectorCases } from '../../../packages/connectors/src/core/suite.ts';

export { createRealWork, drive } from '../../../packages/connectors/src/core/suite.ts';

interface Account {
  credential?: Credential;
  app?: Credential;
  connection?: Partial<ConnectionFacts>;
  reads?: Record<string, unknown>;
}
const parse = (text: string): Record<string, Account> => JSON.parse(text) as Record<string, Account>;
const accounts: Record<string, Account> = {
  ...parse(readFileSync(new URL('public.json', import.meta.url), 'utf8')),
  ...parse(process.env.LIVE_CHECKS || '{}'),
};

/** One line for each thing that a person should look at. run.sh puts them on the page of the run. */
export const note = (line: string): void => {
  const file = process.env.LIVE_NOTES;
  if (file === undefined) process.stdout.write(`${line}\n`);
  else appendFileSync(file, `${line}\n`);
};

/** "$ago:3d" and "$day:3d", wherever they stand. */
export function withDates(value: unknown, now: Date): unknown {
  if (Array.isArray(value)) return value.map((one) => withDates(one, now));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, withDates(one, now)]));
  }
  const [, form, days] = (typeof value === 'string' && /^\$(ago|day):(\d+)d$/.exec(value)) || [];
  if (form === undefined) return value;
  const moment = new Date(now.getTime() - Number(days) * 86_400_000).toISOString();
  return form === 'day' ? moment.slice(0, 10) : moment;
}

/** What of the recorded shape an answer of today has lost, one request after the other. */
export function differences(recording: Recording, exchanges: readonly Exchange[]): string[] {
  return recording.exchanges.flatMap(({ response }, at) => {
    const now = exchanges[at]?.response;
    if (now === undefined || response.json === undefined || now.status !== response.status) return [];
    if (now.json === undefined) return [`request ${at + 1}: the answer is no JSON any more`];
    return shapeDifferences(response.json, now.json).map((difference) => `request ${at + 1}: ${difference}`);
  });
}

export function describeConnector(connector: Connector, cases: ConnectorCases): void {
  const { provider } = connector;
  const account = accounts[provider];
  const needsAccount = cases.credential !== null || cases.app !== undefined;

  describe(`live: ${provider}`, () => {
    if (needsAccount && account?.credential === undefined && account?.app === undefined) {
      note(`not checked: ${provider} has no test account`);
      return;
    }
    const start = (kept: Exchange[]) =>
      createContext(
        {
          fetch: createOutsideFetch(),
          rates: { take: async () => ({ ok: true }) },
          clock: systemClock,
          ids: randomIds,
          mints: createMintCache(),
        },
        connector,
        {
          orgId: 'a0000000-0000-4000-8000-000000000000',
          credential: account?.credential ?? null,
          app: account?.app ?? null,
          connection:
            connector.connect.kind === 'none'
              ? null
              : {
                  id: 'a0000000-0000-4000-8000-000000000001',
                  host: '',
                  external_id: '',
                  external_name: '',
                  scopes: [],
                  can_write: false,
                  granted_resources: [],
                  selected_resources: [],
                  ...account?.connection,
                },
          capture: { keep: async (exchange) => void kept.push(exchange), finish: async () => null },
        },
      ).context;

    test('live: its check says what works', async () => {
      const { capabilities } = await connector.check(start([]));
      const works = (name: string) => capabilities[name]?.state === 'works';
      for (const name of cases.check.works) {
        if (capabilities[name] !== undefined && !works(name))
          note(`${provider}: ${name} does not work today`);
      }
      expect(Object.keys(capabilities).filter(works).length).toBeGreaterThan(0);
    });

    for (const [name, operation] of Object.entries(connector.reads)) {
      const given = account?.reads?.[name];
      const recording = cases.reads[name]?.recording;
      if (given === undefined || recording === undefined) {
        note(`not checked: ${provider} ${name} has no arguments`);
        continue;
      }
      test(`live: ${name} is read, and the recording is like it`, async () => {
        const kept: Exchange[] = [];
        const args = operation.args.parse(withDates(given, systemClock.now()));
        try {
          await operation.run(start(kept), args);
        } catch (error) {
          // A provider that is down tonight says nothing about the recording.
          if (
            !(error instanceof ConnectorError) ||
            !['unavailable', 'timeout', 'rate_limited'].includes(error.kind)
          )
            throw error;
          note(`not checked: ${provider} ${name} did not answer (${error.kind})`);
          return;
        }
        for (const line of differences(recording, kept)) {
          note(`the recording is out of date: ${provider} ${name}, ${line}`);
        }
      });
    }
  });
}
