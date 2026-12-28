/** The records that the tests of sampling stand on: a set, its rounds, and what the engines answered. */

import { codonic, people, type TestApp } from '@superseo/api/testing';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { createTestIds } from '@superseo/testing';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildSample } from '@superseo/testing/builders/measurement';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildAnswerCitation,
  buildAnswerMention,
  buildNamedProduct,
  buildPrompt,
  buildPromptSet,
  buildSampleRound,
} from '@superseo/testing/builders/search_answers';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { sessionOf } from '@superseo/testing/world';

import { jobCall, writeEvent } from '../../../../src/hub/write.ts';
import { databaseCaller } from '../../../../src/pipeline/who.ts';

export const org_id = codonic.id;
export const us = { country: 'US', language: 'en' } as const;
export const german = { country: 'DE', language: 'de' } as const;
export const dayMs = 86_400_000;

export const aProduct = (app: TestApp, more: { name?: string; paused?: boolean; paused_at?: Date } = {}) =>
  buildProduct(app.build, { org_id, ...more });

type SetMore = Partial<Parameters<typeof buildPromptSet>[1]>;

/** A version with these prompts. Two engines, of which one has to be read signed in. */
export const aSet = (app: TestApp, product_id: string, prompt_ids: readonly string[], more: SetMore = {}) =>
  buildPromptSet(app.build, {
    org_id,
    product_id,
    setting: JSON.stringify(us),
    version: 1,
    engines: ['chatgpt', 'perplexity'],
    prompt_ids: [...prompt_ids],
    ...more,
  });

export const prompt = (
  app: TestApp,
  product_id: string,
  more: Partial<Parameters<typeof buildPrompt>[1]> = {},
) => buildPrompt(app.build, { org_id, product_id, need: 'Check a plan set', state: 'active', ...more });

/** A product whose first version was released a month ago, with the yes it runs under. */
export async function released(app: TestApp, prompts = 2, more: SetMore = {}) {
  const product = await aProduct(app);
  const ids: string[] = [];
  for (let at = 0; at < prompts; at += 1) ids.push((await prompt(app, product.id)).id);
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
  });
  const set = await aSet(app, product.id, ids, {
    state: 'released',
    approval_id: approval.id,
    released_at: app.build.at(-30 * dayMs),
    ends_on: '2027-06-01',
    ...more,
  });
  return { product, set, ids, approval };
}

/** The organization's account at an engine. The network of its place is the engine. */
export async function account(
  app: TestApp,
  network: string,
  { state = 'ready', paused = false }: { state?: string; paused?: boolean } = {},
) {
  const known = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('venues').select('id').where('network', '=', network).executeTakeFirst(),
  );
  const venue_id = known?.id ?? (await buildVenue(app.build, { network, name: network })).id;
  const one = await buildAccount(app.build, {
    org_id,
    venue_id,
    ...(paused ? { paused_at: app.build.at() } : {}),
  });
  await buildBrowserProfile(app.build, { org_id, account_id: one.id, state });
  return one;
}

/** Takes every account away again, so that a test begins with none. */
export const noAccounts = (app: TestApp) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('accounts').set({ removed_at: app.build.at() }).where('org_id', '=', org_id).execute(),
  );

/** A closed scheduled round that opened so many days ago. */
export const closedRound = (
  app: TestApp,
  set: { id: string; product_id: string; version: number },
  daysAgo: number,
  more: Partial<Parameters<typeof buildSampleRound>[1]> = {},
) =>
  buildSampleRound(app.build, {
    org_id,
    product_id: set.product_id,
    prompt_set_id: set.id,
    set_version: set.version,
    opens_at: app.build.at(-daysAgo * dayMs),
    state: 'closed',
    closed_at: app.build.at((1 - daysAgo) * dayMs),
    ...more,
  });

export interface AnswerGiven {
  readonly prompt_id: string;
  readonly round_id: string;
  readonly engine?: string;
  readonly by?: 'consumer' | 'api';
  /** The products it names, in their order. */
  readonly names?: readonly { id: string; is_ours: boolean }[];
  readonly state?: 'ok' | 'failed' | 'planned';
  readonly read?: boolean;
  /** The plain match alone has looked at it: whether it names ours, and nothing of who else or in which order. */
  readonly matched?: boolean;
  readonly at?: Date;
  readonly searched?: 'yes' | 'no';
  readonly country?: string;
  readonly place?: string;
  readonly cost_micros?: number;
  /** Whether it counts in the figure of a window. False for an extra round and for a pilot. */
  readonly in_headline?: boolean;
}

export async function answer(app: TestApp, product_id: string, given: AnswerGiven) {
  const { names = [], state = 'ok', read = true, matched = false, at = app.build.at() } = given;
  const ours = names.findIndex(({ is_ours }) => is_ours);
  const sample = await buildSample(app.build, {
    org_id,
    product_id,
    prompt_id: given.prompt_id,
    round_id: given.round_id,
    engine: given.engine ?? 'chatgpt',
    interface: given.by ?? 'consumer',
    in_headline: given.in_headline ?? true,
    setting: JSON.stringify({
      country: given.country ?? 'US',
      language: 'en',
      ...(given.place === undefined ? {} : { place: given.place }),
    }),
    state,
    sampled_at: at,
    cost_micros: given.cost_micros ?? 0,
    ...(state === 'planned' ? {} : { asked_at: at }),
    ...(state === 'ok'
      ? {
          searched: given.searched ?? 'yes',
          ...(!read
            ? {}
            : matched
              ? { named: ours >= 0, named_by: 'match' }
              : { named: ours >= 0, named_first: ours === 0 }),
        }
      : {}),
  });
  if (state === 'ok' && read && !matched) {
    for (const [place, one] of names.entries()) {
      await buildAnswerMention(app.build, {
        org_id,
        product_id,
        sample_id: sample.id,
        sampled_at: sample.sampled_at,
        named_product_id: one.id,
        order: place + 1,
      });
    }
  }
  return sample;
}

export const named = (app: TestApp, product_id: string, name: string, is_ours = false) =>
  buildNamedProduct(app.build, { org_id, product_id, name, is_ours });

/** So many needs with one prompt each. */
export async function needs(app: TestApp, product_id: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let at = 0; at < count; at += 1) ids.push((await prompt(app, product_id, { need: `need ${at}` })).id);
  return ids;
}

/** The pages an answer cites, each of a source or of an address that was not sorted yet. */
export type Cited = readonly { id?: string; url: string; host: string; title?: string }[];

export async function cites(
  app: TestApp,
  sample: { id: string; product_id: string; sampled_at: Date },
  pages: Cited,
): Promise<void> {
  for (const [at, page] of pages.entries()) {
    await buildAnswerCitation(app.build, {
      org_id,
      product_id: sample.product_id,
      sample_id: sample.id,
      sampled_at: sample.sampled_at,
      url: page.url,
      host: page.host,
      title: page.title ?? '',
      position: at + 1,
      ...(page.id === undefined ? {} : { cited_source_id: page.id }),
    });
  }
}

/**
 * Four closed rounds in which every prompt got eight answers on one engine. `given` says what the answer to the
 * prompt of this place was, by its place among the eight.
 */
export async function askedWindow(
  app: TestApp,
  set: { id: string; product_id: string; version: number },
  prompts: readonly string[],
  given: (prompt: number, run: number) => Partial<AnswerGiven> & { cites?: Cited },
  {
    newest = 1,
    engine = 'chatgpt',
    rounds = [],
  }: { newest?: number; engine?: string; rounds?: Awaited<ReturnType<typeof closedRound>>[] } = {},
) {
  for (let at = rounds.length; at < 4; at += 1)
    rounds.push(await closedRound(app, set, newest + 7 * (3 - at)));
  const samples: Awaited<ReturnType<typeof answer>>[] = [];
  for (const [at, prompt_id] of prompts.entries()) {
    for (let run = 0; run < 8; run += 1) {
      const round = rounds[Math.floor(run / 2)];
      if (round === undefined) continue;
      const { cites: pages = [], ...more } = given(at, run);
      const sample = await answer(app, set.product_id, {
        prompt_id,
        round_id: round.id,
        engine,
        at: round.opens_at,
        ...more,
      });
      await cites(app, sample, pages);
      samples.push(sample);
    }
  }
  return { rounds, samples };
}

/** What the operation of a person does, for one that no route serves yet: her transaction, her events, her jobs. */
export async function asPerson<Result>(
  app: TestApp,
  { identityId, operation }: { identityId: string; operation: string },
  work: (call: PortCall<Trx>) => Promise<Result>,
): Promise<Result> {
  const { api } = app.main;
  const caller = await api.identify({ kind: 'session', value: sessionOf(identityId) });
  if (caller.kind !== 'person') throw new Error('The session is not that of a person');
  const { jobs } = api.ports;
  const parts = {
    orgId: org_id,
    clock: app.clock,
    ids: createTestIds(9_000 + app.build.next()),
    jobs,
  };
  return api.database.transaction(databaseCaller(caller, org_id), (trx) =>
    work({
      ...jobCall({ ...parts, trx, jobKind: 'release.second_reader', server: 'main' }),
      caller,
      operation,
      emit: (event) => writeEvent({ trx, caller, operation, orgId: org_id, jobs }, event),
    }),
  );
}
