/** What the tests of a round stand on: a released set with its accounts, and engines that a test tells what to say. */
import { readFile } from 'node:fs/promises';
import { codonic, people, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildPrompt, buildPromptSet } from '@superseo/testing/builders/search_answers';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { type RawBuilder, sql } from 'kysely';
import type { ScriptedPage, scriptBrowser, TestWorker } from '../../src/testing.ts';
import { chatgpt, perplexity, results, type Shown } from './pages.ts';

export const org_id = codonic.id;
export const hourMs = 3_600_000;
export const dayMs = 24 * hourMs;
export const setting = { country: 'US', language: 'en' } as const;

export const query = <Row>(app: TestApp, asked: RawBuilder<Row>): Promise<Row[]> =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);

const networks = ['chatgpt', 'perplexity', 'ai_overviews'] as const;
export type Engine = (typeof networks)[number];
interface Entry {
  readonly name: string;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly browser_rule: Readonly<Record<string, unknown>>;
}
/** The entry as the platform ships it, so that what it closes is closed in a test too. */
const entryOf = async (network: Engine): Promise<Entry> =>
  JSON.parse(
    await readFile(
      new URL(`../../../../knowledge/rulebook/${network}/_network.json`, import.meta.url),
      'utf8',
    ),
  ) as Entry;

/** The rulebook's entry of each engine, which lets a job type there. */
export async function buildPlaces(app: TestApp): Promise<Readonly<Record<Engine, string>>> {
  // The test accounts are signed in in the cloud, and the platform lets that organization do so.
  await app.staff.owner.ok('switch.set', {
    key: 'cloud_signed_in',
    org_id,
    is_on: true,
    reason: 'The sampling accounts of the test',
  });
  const ids: Partial<Record<Engine, string>> = {};
  for (const network of networks) {
    const { name, url, hosts, browser_rule } = await entryOf(network);
    const { id } = await buildVenue(app.build, {
      network,
      name,
      url,
      hosts: [...hosts],
      browser_rule: JSON.stringify(browser_rule),
    });
    ids[network] = id;
  }
  return ids as Record<Engine, string>;
}

export interface SetAsked {
  readonly engines?: readonly Engine[];
  readonly api_engines?: readonly Engine[];
  readonly prompts?: number;
  readonly kinds?: readonly string[];
  readonly prompt_state?: string;
  readonly runs?: number;
  readonly accounts?: boolean;
  readonly more?: Partial<Parameters<typeof buildPromptSet>[1]>;
  readonly name?: string;
}

/** A product whose set was released a month ago, with the yes that names its accounts. */
export async function released(app: TestApp, venues: Readonly<Record<Engine, string>>, asked: SetAsked = {}) {
  const { engines = ['chatgpt'], prompts = 1, runs = 1, accounts = true } = asked;
  const product = await buildProduct(app.build, {
    org_id,
    name: asked.name ?? `Plancheck${app.build.next()}`,
    sample_day: 'monday',
  } as never);
  const account_ids: string[] = [];
  if (accounts && engines.includes('chatgpt') && !asked.api_engines?.includes('chatgpt')) {
    const account = await buildAccount(app.build, { org_id, venue_id: venues.chatgpt });
    await buildBrowserProfile(app.build, { org_id, account_id: account.id, state: 'ready' });
    account_ids.push(account.id);
  }
  const prompt_ids: string[] = [];
  for (let at = 0; at < prompts; at += 1) {
    const { id } = await buildPrompt(app.build, {
      org_id,
      product_id: product.id,
      need: `need ${at}`,
      state: asked.prompt_state ?? 'active',
      kind: asked.kinds?.[at] ?? 'best_of',
    });
    prompt_ids.push(id);
  }
  const approval = await buildApproval(app.build, {
    org_id,
    product_id: product.id,
    operation: 'sample.set_release',
    state: 'approved',
    decided_by: people.dana.membershipId,
    decided_at: app.build.at(-30 * dayMs),
    decided_channel: 'app',
    decided_session_id: org_id,
    use_by: app.build.at(150 * dayMs),
    payload: JSON.stringify({
      product_id: product.id,
      engines: [
        {
          engine: 'chatgpt',
          interface: 'consumer',
          accounts: account_ids.map((id) => ({ id, handle: 'x' })),
        },
      ],
    }),
  } as never);
  const set = await buildPromptSet(app.build, {
    org_id,
    product_id: product.id,
    setting: JSON.stringify(setting),
    version: 1,
    engines: [...engines],
    api_engines: [...(asked.api_engines ?? [])],
    runs_per_round: runs,
    prompt_ids,
    state: 'released',
    approval_id: approval.id,
    released_at: app.build.at(-30 * dayMs),
    ends_on: '2028-06-01',
    ...asked.more,
  });
  return { product, set, prompt_ids, approval, account_ids };
}

export type Says = Shown | ScriptedPage;
/**
 * The engines behind the scripted browser: a new conversation, the prompt that is typed, and the answer to it. The
 * canary is answered by itself, unless `canary` says otherwise.
 */
export function engineBrowser(
  says: (prompt: string, engine: Engine) => Says,
  canary: Says = { text: ['144'] },
) {
  let prompt: string | null = null;
  const asked: string[] = [];
  const show = ({ command, args }: Parameters<Parameters<typeof scriptBrowser>[1]>[0]): ScriptedPage => {
    if (command === 'act') {
      prompt = String((args.fields as { value: string }[])[0]?.value);
      asked.push(prompt);
      return {};
    }
    const { address = '' } = (args.step ?? {}) as { address?: string };
    if (address !== '') {
      current = address;
      prompt = address.includes('google.com') ? new URL(address).searchParams.get('q') : null;
      if (prompt !== null) asked.push(prompt);
    }
    const engine: Engine = current.includes('chatgpt')
      ? 'chatgpt'
      : current.includes('perplexity')
        ? 'perplexity'
        : 'ai_overviews';
    if (prompt === null) {
      const before = says('', engine);
      if (!('text' in before)) return before;
      return { tree: engine === 'chatgpt' ? chatgpt.fresh(before.model) : perplexity.fresh() };
    }
    const said = prompt.startsWith('What is 12 times') ? canary : says(prompt, engine);
    if (!('text' in said)) return said;
    if (engine === 'chatgpt')
      return { tree: said.cited === undefined ? chatgpt.finished(said) : chatgpt.open(said) };
    return {
      tree:
        engine === 'perplexity' ? perplexity.finished(said) : results(said.text.length === 0 ? null : said),
    };
  };
  let current = '';
  return { show, asked: asked as readonly string[] };
}

/** Works everything that is due until `until` has passed, and moves the clock from one job to the next. */
export async function workUntil(
  app: TestApp,
  worker: TestWorker,
  browser: ReturnType<typeof scriptBrowser>,
  untilMs: number,
  kinds: readonly JobKind[] = [
    'sample.answer',
    'sample.read_answer',
    'sample.round_close',
    'sample.read_source',
  ],
) {
  const until = app.clock.now().getTime() + untilMs;
  const ends = [];
  for (let turn = 0; turn < 400; turn += 1) {
    ends.push(...(await browser.workThrough(worker, 5 * 60_000)));
    const next = (await worker.queued())
      .filter(({ kind }) => kinds.includes(kind as JobKind))
      .map(({ run_at }) => run_at.getTime())
      .filter((at) => at > app.clock.now().getTime());
    const at = Math.min(...next);
    if (at > until) return ends;
    app.clock.advance(at - app.clock.now().getTime());
  }
  throw new Error('The round has no end');
}

type Row = Record<string, unknown>;
export const roundsOf = (app: TestApp, product_id: string) =>
  query(
    app,
    sql<
      Row & { id: string; state: string }
    >`select * from sample_rounds where product_id = ${product_id} order by opens_at, id`,
  );
export const runsOf = (app: TestApp, product_id: string) =>
  query(
    app,
    sql<Row & { id: string; state: string; round_id: string; prompt_id: string; sampled_at: Date }>`
      select * from samples where product_id = ${product_id} order by sampled_at, engine, run_no, id`,
  );

/** What an operation queued goes to the worker, as the queue that both share in production has it. */
export async function carry(app: TestApp, worker: TestWorker, kind: JobKind): Promise<void> {
  const job = app.fakes.jobs.of(kind).at(-1);
  if (job === undefined) throw new Error(`No operation queued ${kind}`);
  await worker.add(kind, job.payload, job.key == null ? {} : { key: job.key });
}

/** What the reader answers from now on. */
export function readerSays(app: TestApp, output: unknown = { products: [], not_on_fact_sheet: [] }): void {
  for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
    provider.reset();
    provider.script('analyst.read_answer', { output });
  }
}

/** The sessions of the people and of the staff stay good, however far the clock has gone. */
export const stillSignedIn = (app: TestApp) => {
  const now = app.clock.now();
  return query(
    app,
    sql`update sessions set signed_in_at = ${now}, last_used_at = ${now}, expires_at = ${new Date(now.getTime() + dayMs)}`,
  );
};
