/**
 * The app with a browser behind it: the broker answers what a test says, and `fetch` is given. A place whose
 * rule lets the browser write, an account that is signed in to it, and sessions that run there.
 */
import { codonic, createTestApp, people, type TestApp, type TestAppOptions } from '@superseo/api/testing';
import { json } from '@superseo/db';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildRunner,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildDraft } from '@superseo/testing/builders/draft';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { expect } from 'vitest';
import type { FetchedPage } from '../../../../src/domain/browser/fetcher.ts';
import { type RunnerMessage, runnerMessageSchema } from '../../../../src/domain/browser/protocol.ts';
import { asJob } from '../../../../src/domain/machines/call.ts';
import { payloadHash } from '../../../../src/domain/release/payload.ts';
import { forgetStored, type ToForget } from '../../../../src/domain/removals/forget.ts';
import { readSealingKey, type SealedFor, sealTo } from '../../../../src/domain/secrets/broker/index.ts';

export const site = 'forum.example';
export const page = `https://${site}/new`;
export const org_id = codonic.id;

export interface BrowserApp extends TestApp {
  /** What was fetched, and what the next fetch answers. */
  readonly web: { asked: string[]; answer: (url: string) => Partial<FetchedPage> };
  /** What the runners were told, and the cloud broker under null, and whether they are connected. */
  readonly machines: { told: { runner_id: string | null; message: RunnerMessage }[]; isOn: boolean };
}

/** The key pairs of the cloud broker, the newest first, and that of a runner. */
export const cloudKey = await readSealingKey(new Uint8Array(32).fill(7));
export const olderCloudKey = await readSealingKey(new Uint8Array(32).fill(6));
export const runnerKey = await readSealingKey(new Uint8Array(32).fill(5));

/** What the page sends: the value, sealed for one place and one entry. */
export const sealedBy = async (
  key: { publicKey: Uint8Array },
  what: Omit<SealedFor, 'org_id'>,
  value = 'correct horse',
) => Buffer.from(await sealTo(key.publicKey, value, { org_id, ...what })).toString('base64');

export async function createBrowserApp(options: TestAppOptions = {}): Promise<BrowserApp> {
  const web: BrowserApp['web'] = { asked: [], answer: () => ({}) };
  const machines: BrowserApp['machines'] = { told: [], isOn: true };
  let made: TestApp | undefined;
  const browser = {
    command: (...given: Parameters<TestApp['fakes']['ports']['browser']['command']>) => {
      if (made === undefined) throw new Error('The app is not there yet');
      return made.fakes.ports.browser.command(...given);
    },
    fetch: async ({ url }: { url: string }): Promise<FetchedPage> => {
      web.asked.push(url);
      const text = '<html><head><title>Pad</title></head><body><p>Opens fast &amp; safe.</p></body></html>';
      return {
        url,
        status: 200,
        content_type: 'text/html; charset=utf-8',
        bytes: text.length,
        redirects: 0,
        text,
        ...web.answer(url),
      };
    },
    platform_hosts: ['superseo.example'],
    sealing_keys: [cloudKey.publicKey, olderCloudKey.publicKey],
    tellRunner: async (_call: unknown, runner_id: string | null, message: RunnerMessage) => {
      if (machines.isOn) machines.told.push({ runner_id, message: runnerMessageSchema.parse(message) });
      return machines.isOn;
    },
  };
  made = await createTestApp({ ...options, ports: { ...options.ports, browser } });
  return Object.assign(made, { web, machines });
}

const done = new WeakMap<TestApp, number>();
/**
 * What the worker does with the `browser.forget` jobs that were queued since the last time. The fake queue keeps a job
 * whose transaction was undone, and `stays` is then its answer.
 */
export async function forgetQueued(app: TestApp): Promise<string[]> {
  const queued = app.fakes.jobs.of('browser.forget');
  const { api } = app.main;
  const parts = { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs };
  const answers: string[] = [];
  for (const { payload } of queued.slice(done.get(app) ?? 0)) {
    const { org_id: orgId, ...gone } = payload as unknown as { org_id: string } & ToForget;
    const where = { server: 'main', orgId, jobKind: 'browser.forget' } as const;
    answers.push(await forgetStored({ inOrg: (work) => asJob(parts, where, work), ports: api.ports }, gone));
  }
  done.set(app, queued.length);
  return answers;
}

/** A change whose audit row cannot be written: everything that it did in its transaction is undone. */
export async function failsAtTheEnd(app: TestApp, operation: string, work: () => Promise<unknown>) {
  const pool = app.database.pool('superseo_owner');
  await pool.query(`create function public.fail_late() returns trigger language plpgsql as $$
    begin raise exception 'The audit row cannot be written'; end $$`);
  await pool.query(`create trigger fail_late before insert on audit_log for each row
    when (new.operation = '${operation}' and new.outcome = 'ok') execute function public.fail_late()`);
  try {
    await expect(work()).rejects.toThrow();
  } finally {
    await pool.query('drop function public.fail_late() cascade');
  }
}

/** Puts the switch on, for Codonic alone or for everybody. */
export const switchOn = (app: TestApp, key: string, only = true) =>
  app.build.row('feature_switches', { key, org_id: only ? org_id : null, is_on: true, reason: 'A test' });

export const switchOff = (app: TestApp, key: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.deleteFrom('feature_switches').where('key', '=', key).execute(),
  );

export const buildForum = (app: TestApp, rule: Record<string, unknown> = {}) =>
  buildVenue(app.build, {
    hosts: [site],
    url: `https://${site}/`,
    verify_state: 'verified',
    last_verified_at: app.build.at(),
    browser_rule: json({ may_write: true, search_fields: ['Search'], ...rule }) as never,
  });

/** A network, an account in it, and a task of a product for that account. */
export async function buildSignedIn(app: TestApp, given: { kind?: string; state?: string } = {}) {
  const venue = await buildForum(app);
  const product = await buildProduct(app.build, { org_id });
  const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
  const task = await buildTask(app.build, {
    org_id,
    product_id: product.id,
    venue_id: venue.id,
    account_id: account.id,
    kind: given.kind ?? 'communities.community_post',
    state: given.state ?? 'preparing',
    route: 'browser',
  });
  return { venue, product, account, task };
}
export type SignedIn = Awaited<ReturnType<typeof buildSignedIn>>;

export const buildCloudProfile = (app: TestApp, account_id: string) =>
  buildBrowserProfile(app.build, {
    org_id,
    account_id,
    state: 'ready',
    signed_in_origins: [`https://${site}`],
  });

export const buildRunnerNow = (
  app: TestApp,
  values: Record<string, unknown> = { online_since: app.clock.now() },
) =>
  buildRunner(app.build, {
    org_id,
    state: 'enrolled',
    sealing_key: Buffer.from(runnerKey.publicKey),
    ...values,
  });

/** A session of the account that runs, in the scope that its profile is signed in to. */
export async function buildRunning(app: TestApp, { product, account, task }: SignedIn, values = {}) {
  const profile = await buildCloudProfile(app, account.id);
  return buildBrowserSession(app.build, {
    org_id,
    product_id: product.id,
    account_id: account.id,
    task_id: task.id,
    profile_id: profile.id,
    state: 'running',
    allow_list: [site],
    goal: 'The post stands at an address of this host',
    ...values,
  });
}

/** A session on the open web that runs, for a task at the same kind of place. */
export async function buildOpenWeb(app: TestApp, values: Record<string, unknown> = {}) {
  const venue = await buildForum(app);
  const product = await buildProduct(app.build, { org_id });
  const task = await buildTask(app.build, {
    org_id,
    product_id: product.id,
    venue_id: venue.id,
    kind: 'communities.directory_submission',
    state: 'preparing',
  });
  const session = await buildBrowserSession(app.build, {
    org_id,
    product_id: product.id,
    task_id: task.id,
    state: 'running',
    allow_list: [site],
    goal: 'The listing stands in the directory',
    ...values,
  });
  return { venue, product, task, session };
}

export const seen = {
  url: page,
  title: 'New post',
  tree: '[1] textbox "Title"\n[2] button "Post"',
  element_count: 2,
  is_cut: false,
  tabs: 1,
  wall: null,
  step: 4,
};

/** What an approved item is about. A page of the open web has no account. */
interface Work {
  readonly venue: { readonly id: string };
  readonly product: { readonly id: string };
  readonly task: { readonly id: string };
  readonly account: { readonly id: string } | null;
}

/** An item of `browser.act` that a person approved, and that leaves at `leaves_at`. */
export function buildApprovedWrite(
  app: TestApp,
  { venue, product, account, task }: Work,
  { payload, ...values }: Record<string, unknown> & { payload?: Record<string, unknown> } = {},
) {
  const goesOut = payload ?? {
    address: page,
    account_id: account?.id ?? null,
    fields: [{ name: 'Title', value: 'Pad 2 is out' }],
    control: 'Post',
    draft_version_id: null,
  };
  return buildApproval(app.build, {
    org_id,
    product_id: product.id,
    task_id: task.id,
    venue_id: venue.id,
    account_id: account?.id ?? null,
    operation: 'browser.act',
    route: 'browser',
    payload: json(goesOut) as never,
    payload_hash: payloadHash(goesOut),
    state: 'approved',
    decided_by: people.dana.membershipId,
    decided_at: app.clock.now(),
    decided_channel: 'app',
    decided_session_id: people.dana.identityId,
    leaves_at: app.clock.now(),
    use_by: new Date(app.clock.now().getTime() + 86_400_000),
    ...values,
  });
}

export const thePost = (session_id: string) => ({
  session_id,
  address: page,
  fields: [{ name: 'Title', value: 'Pad 2 is out' }],
  control: 'Post',
});

/** Changes rows of a test as the program that owns them would. */
export const change = (
  app: TestApp,
  table:
    | 'browser_sessions'
    | 'browser_profiles'
    | 'tasks'
    | 'accounts'
    | 'approvals'
    | 'runners'
    | 'org_settings'
    | 'handoffs'
    | 'standing_approvals',
  id: string,
  set: Record<string, unknown>,
) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table as 'tasks')
      .set(set as never)
      .where((table === 'org_settings' ? 'org_id' : 'id') as 'id', '=', id)
      .execute(),
  );

export const picture = {
  url: page,
  at: '2027-01-12T09:00:00.000Z',
  width: 1280,
  height: 800,
  content_type: 'image/jpeg',
  base64: Buffer.from('a picture').toString('base64'),
};

/**
 * A text that a person approved with `approval.request` for the browser: a version of a draft, one place and one
 * account, and no word of the fields of the page.
 */
export async function buildApprovedText(
  app: TestApp,
  { venue, product, task, account }: Work,
  values: Record<string, unknown> = {},
) {
  const { version } = await buildDraft(app.build, { org_id, product_id: product.id, venue_id: venue.id });
  const approval = await buildApprovedWrite(
    app,
    { venue, product, task, account },
    {
      operation: 'approval.request',
      account_id: account?.id ?? null,
      draft_version_id: version.id,
      payload: { draft_version_id: version.id, venue_id: venue.id, account_id: account?.id ?? null },
      ...values,
    },
  );
  return { version, approval, body: version.body ?? '' };
}

/** A line of the action log as the broker writes it. */
export const logLine = (n: number, at: Date, more: Record<string, unknown> = {}) => ({
  n,
  at: at.toISOString(),
  by: 'agent',
  what: 'press',
  address: page,
  outcome: 'done',
  reason: null,
  cost_micros: 100,
  frame: `frame-${n}`,
  element: 'Post',
  ...more,
});
