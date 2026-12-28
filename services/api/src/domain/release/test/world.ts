/**
 * Codonic with one product, one place and one account, and the lines of a release over the real step. Each
 * line's handler does what its group's does with the domain functions, and `did` holds what went out.
 */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { operation, refuse } from '@superseo/api-contract/ops';
import type { ReleaseItem } from '@superseo/api-contract/ports';
import { mainOperations } from '@superseo/api-contract/registry';
import { type JsonObject, json } from '@superseo/db';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { people } from '@superseo/testing/world';
import { z } from 'zod';
import { groupLoaders } from '../../../compose.ts';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { type AnyHandler, person, type RouteGroup } from '../../../declare.ts';
import type { GroupLoaders } from '../../../pipeline/routes.ts';
import { codonic, createTestApp, type MainCalls, type TestCallOptions } from '../../../testing.ts';
import type { Plugin } from '../../../wiring/define.ts';
import { asJob } from '../../machines/call.ts';
import { createSweep } from '../../machines/index.ts';
import {
  cancelApproval,
  type Desk,
  declineStanding,
  deskFor,
  deskOf,
  endStanding,
  expireStanding,
  giveApproval,
  giveStanding,
  markRuleRead,
  type Proposal,
  pauseStanding,
  proposeStanding,
  renewStanding,
  resumeStanding,
  type StandingRow,
  sendBackApproval,
  tightenStanding,
} from '../index.ts';

const day = 86_400_000;
const anything = z.looseObject({});
const line = (handler: unknown): [RouteGroup['contracts'][string], AnyHandler] => [
  operation({ input: anything, output: anything }),
  handler as AnyHandler,
];

type Input = Record<string, never> & { id: string; ends_at?: string; reason?: string };
const at = (input: Input) => ({
  ...input,
  ...(input.ends_at === undefined ? {} : { ends_at: new Date(input.ends_at) }),
});
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

function lines(did: string[], posted: ReadonlyMap<string, ReleaseItem>): RouteGroup[] {
  /** The input of the call is the item, or the version whose post was made with `post`. The effect is one line in `did` and the sender's job. */
  const releases = person({
    payload: anything,
    request(_ctx, input: Record<string, unknown>) {
      if ('payload' in input) return input as unknown as ReleaseItem;
      const item = posted.get(String(input.draft_version_id));
      if (item === undefined) throw refuse.notFound('version');
      return item;
    },
    async run(ctx, item) {
      did.push(`${ctx.operation} ${item.approval_id}`);
      await ctx.enqueue({
        kind: 'send.approved',
        payload: { approval_id: item.approval_id },
        run_at: item.leaves_at,
        key: `send:${item.approval_id}`,
      });
      ctx.record({ kind: 'approval', id: item.approval_id });
      return { id: item.approval_id };
    },
  });
  const changes = (work: (desk: Desk, input: never, ctx: WriteContext) => Promise<unknown>) => ({
    would: () => ({ what: 'It changes.' }),
    async run(ctx: WriteContext, input: never) {
      const row = plain(await work(deskOf(ctx), input, ctx));
      if (typeof row.id === 'string') {
        ctx.record({
          kind: ctx.operation.startsWith('standing') ? 'standing_approval' : 'approval',
          id: row.id,
        });
      } else {
        ctx.unchanged();
      }
      return row;
    },
  });
  const works = (name: string) => ({
    would: () => ({ what: `${name} runs.` }),
    run(ctx: WriteContext) {
      did.push(name);
      ctx.unchanged();
      return {};
    },
  });
  const all: Record<string, [RouteGroup['contracts'][string], AnyHandler]> = {
    'approval.give': line(
      changes(async (desk, input: { approval_id: string; fingerprint: string }, ctx) => {
        const row = await giveApproval(desk, input);
        await ctx.runApproved(row.id);
        return row;
      }),
    ),
    'approval.get': line({
      async run(ctx: ReadContext, input: { approval_id: string }) {
        const row = await ctx.trx
          .selectFrom('approvals')
          .select(['id', 'kind', 'state', 'leaves_at', 'standing_approval_id'])
          .where('id', '=', input.approval_id)
          .executeTakeFirst();
        if (row === undefined) throw refuse.notFound('approval');
        return row;
      },
    }),
    'approval.send_back': line(changes(sendBackApproval)),
    'approval.cancel': line(changes(cancelApproval)),
    'standing.propose': line(
      changes(async (desk, input: Input) => {
        const { row } = await proposeStanding(desk, at(input) as unknown as Proposal);
        return row;
      }),
    ),
    'standing.give': line(changes((desk, input: Input) => giveStanding(desk, at(input) as never))),
    'standing.decline': line(changes(declineStanding)),
    'standing.tighten': line(changes((desk, input: Input) => tightenStanding(desk, at(input) as never))),
    'standing.pause': line(changes(pauseStanding)),
    'standing.end': line(changes(endStanding)),
    'standing.resume': line(changes((desk, input: Input) => resumeStanding(desk, input.id))),
    'standing.renew': line(changes((desk, input: Input) => renewStanding(desk, at(input) as never))),
    'venue.report': line(
      changes(async (desk, input: Input) => ({ read: await markRuleRead(desk, input.id) })),
    ),
    'browser.act': line({
      by_state: (_ctx: unknown, input: { payload?: unknown }) =>
        input.payload === undefined ? 'confirm' : 'person',
      person: releases,
      confirm: works('browser.act'),
    }),
  };
  for (const name of [
    'source.audit_start',
    'metric.collect_paid',
    'source.pull_request_open',
    'task.create',
  ]) {
    all[name] = line(works(name));
  }
  for (const entry of mainOperations) {
    if (entry.release === 'person') all[entry.name] = line(releases);
  }
  const groups = new Map<string, RouteGroup>();
  for (const [name, [contract, handler]] of Object.entries(all)) {
    const group = name.split('.')[0] ?? '';
    const held = groups.get(group);
    groups.set(group, {
      server: 'main',
      group,
      contracts: { ...held?.contracts, [name]: contract },
      handlers: { ...held?.handlers, [name]: handler },
    });
  }
  return [...groups.values()];
}

/** The calls with any input: the contracts of these groups are the test's own. */
interface Calls {
  call(
    name: string,
    input: unknown,
    options?: TestCallOptions,
  ): Promise<{ status: string } & Record<string, never>>;
  ok(name: string, input: unknown, options?: TestCallOptions): Promise<Record<string, never>>;
  refused(
    name: string,
    input: unknown,
    options?: TestCallOptions,
  ): Promise<{ reason: string; field?: string; needs?: string; next?: { text: string; operation?: string } }>;
}
export const free = (calls: MainCalls): Calls => calls as unknown as Calls;

export interface DraftOptions {
  text?: string;
  author?: 'person' | 'person_agent' | 'platform_agent';
  checks?: Record<string, 'warn' | 'fail' | 'not_run' | 'overridden' | 'pending'>;
  text_kind?: string;
  venue_id?: string;
  /** Another version of this draft. */
  draft_id?: string;
  facts_used?: JsonObject[];
  state?: string;
  task_id?: string;
  mail_thread_id?: string;
  lead_person_id?: string;
}

export async function createReleaseWorld(
  environment: Readonly<Record<string, string>> = {},
  plugins: readonly Plugin[] = [],
) {
  const did: string[] = [];
  const posted = new Map<string, ReleaseItem>();
  const app = await createTestApp({
    environment,
    plugins,
    async loaders(server): Promise<GroupLoaders> {
      const real = await groupLoaders(server);
      if (server === 'admin') return real;
      const own = lines(did, posted).map((entry) => [entry.group, async () => ({ default: entry })]);
      return { ...real, ...Object.fromEntries(own) };
    },
  });
  const { build, clock } = app;
  const org_id = codonic.id;
  const product = await buildProduct(build, { org_id, name: 'Codonic Editor' });
  const network = `network-of-tests-${build.next()}`;
  const whole = await buildVenue(build, { network });
  const placeWith = (values: Record<string, unknown> = {}) =>
    buildVenue(build, {
      network,
      community: `community-${build.next()}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
      ...values,
    });
  const place = await placeWith();
  const accountWith = (values: Record<string, unknown> = {}) =>
    build.row('accounts', {
      org_id,
      venue_id: whole.id,
      handle: `codonic-${build.next()}`,
      standing: 'good',
      first_used_at: build.at(-60 * day),
      ...values,
    });
  const account = await accountWith({ owner_id: people.dana.membershipId });

  /** A version of a draft with its eight checks: passed, unless the test says otherwise. */
  async function draft(options: DraftOptions = {}) {
    const { text = `A note, number ${build.next()}`, author = 'platform_agent', checks = {} } = options;
    const held =
      options.draft_id === undefined
        ? await build.row('drafts', {
            org_id,
            product_id: product.id,
            venue_id: options.venue_id ?? place.id,
            text_kind: options.text_kind ?? 'weekly_note',
            state: options.state ?? 'ready',
            title: 'A note',
            task_id: options.task_id ?? null,
            mail_thread_id: options.mail_thread_id ?? null,
            lead_person_id: options.lead_person_id ?? null,
          })
        : { id: options.draft_id };
    const version = await build.row('draft_versions', {
      org_id,
      draft_id: held.id,
      version: options.draft_id === undefined ? 1 : build.next() + 1,
      author_kind: author,
      author_agent_type: author === 'platform_agent' ? 'drafter' : null,
      author_provider: author === 'platform_agent' ? 'anthropic' : null,
      author_id: author === 'platform_agent' ? null : people.dana.membershipId,
      body: text,
      check_state: 'passed',
      facts_used: json(options.facts_used ?? []) as never,
    });
    for (const { key } of guardrailChecks) {
      const result = checks[key] ?? 'pass';
      await build.row('guardrail_checks', {
        org_id,
        product_id: product.id,
        draft_version_id: version.id,
        check_key: key,
        result,
        ...(result === 'not_run' ? { not_run_reason: 'The model did not answer' } : {}),
        ...(result === 'overridden' ? { overridden_at: build.at(), override_reason: 'It is right' } : {}),
      });
    }
    return { draft_id: held.id, id: version.id, text };
  }

  /** The item that a post of a version is. */
  const post = (version: { id: string; text: string }, more: Partial<ReleaseItem> = {}): ReleaseItem => {
    const item: ReleaseItem = {
      payload: { venue_id: place.id, account_id: account.id, route: 'api', final_text: version.text },
      product_id: product.id,
      draft_version_id: version.id,
      standing_kind: 'post_api',
      text_kind: 'weekly_note',
      venue_id: place.id,
      account_id: account.id,
      route: 'api',
      ...more,
    };
    posted.set(version.id, item);
    return item;
  };

  const proposal = {
    product_id: product.id,
    kind: 'post_api',
    venue_id: place.id,
    account_id: account.id,
    scope: { text_kinds: ['weekly_note'], campaign: null },
    caps: { per_day: 1 },
    budget_cents: 500,
    reason: 'It is the same note every week',
  };

  async function propose(more: Record<string, unknown> = {}, examples?: string[]): Promise<StandingRow> {
    const drafts =
      examples ??
      (await Promise.all(
        [1, 2, 3].map(async () => (await draft({ venue_id: String(more.venue_id ?? place.id) })).id),
      ));
    return (await free(app.as.member).ok('standing.propose', {
      ...proposal,
      ...more,
      examples: drafts,
    })) as unknown as StandingRow;
  }
  async function standing(more: Record<string, unknown> = {}, examples?: string[]): Promise<StandingRow> {
    const row = await propose(more, examples);
    return (await free(app.as.owner).ok('standing.give', {
      id: row.id,
      fingerprint: row.fingerprint,
    })) as unknown as StandingRow;
  }

  /** Works as a job of the worker does: its own transaction, with the real ports. */
  const asWorker = <Result>(work: (desk: Desk) => Promise<Result>, jobKind = 'send.approved') => {
    const { api } = app.main;
    return asJob(
      { database: api.database, clock, ids: api.ids, jobs: api.ports.jobs },
      { server: 'main', orgId: org_id, jobKind },
      (call) => work(deskFor(call, api.ports.machines, api.config.hard)),
    );
  };
  /** The sweep of a minute, and what the job `standing.expire` does with a standing approval that it queued. */
  const sweep = async () => {
    const { api } = app.main;
    const { admin, system } = app.database;
    const { machines } = api.ports;
    const { due, failed } = await createSweep({
      app: api.database,
      admin,
      system,
      clock,
      ids: api.ids,
      jobs: api.ports.jobs,
      machines,
    }).organization(org_id, clock.now());
    if (failed.length > 0) throw new Error(`The sweep failed: ${JSON.stringify(failed)}`);
    for (const { jobs } of due)
      for (const { kind, payload } of jobs)
        if (kind === 'standing.expire')
          await asWorker((desk) => expireStanding(desk, String(payload?.standing_approval_id)), kind);
    return (timer: string) => due.filter((one) => one.timer === timer).map(({ record }) => record.id);
  };
  /** Its checks failed, as `draft.run_checks` says it at its end, after so many rounds of the writer. */
  const flag = async (
    version: { id: string; draft_id: string },
    set: object = {},
    check_state = 'flagged',
  ) => {
    await change('drafts', { state: 'drafting', review_rounds: 2, ...set }, version.draft_id);
    const { api } = app.main;
    await asJob(
      { database: api.database, clock, ids: api.ids, jobs: api.ports.jobs },
      { server: 'main', orgId: org_id, jobKind: 'draft.run_checks' },
      async (call) => {
        await call.trx
          .updateTable('draft_versions')
          .set({ check_state })
          .where('id', '=', version.id)
          .execute();
        await api.ports.machines.transition(call, { table: 'drafts', id: version.draft_id, to: 'flagged' });
      },
    );
  };
  const row = async (id: string) => {
    const found = await app.find('approvals', id);
    if (found === undefined) throw new Error(`No approval ${id}`);
    return found;
  };
  const standingRow = async (id: string) => {
    const found = await app.find('standing_approvals', id);
    if (found === undefined) throw new Error(`No standing approval ${id}`);
    return found;
  };
  const change = (
    table:
      | 'org_settings'
      | 'standing_approvals'
      | 'approvals'
      | 'products'
      | 'accounts'
      | 'mailboxes'
      | 'sequences'
      | 'drafts'
      | 'lead_people'
      | 'opportunities'
      | 'org_venue_overrides'
      | 'feature_switches',
    set: object,
    id?: string,
  ) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable(table as 'approvals')
        .set(set as never)
        .where((id === undefined ? 'org_id' : 'id') as 'id', '=', id ?? org_id)
        .execute();
    });
  /** Sets a check of a version, as a new run of it would. */
  const recheck = (versionId: string, check_key: string, result: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('guardrail_checks')
        .set({ result, ...(result === 'not_run' ? { not_run_reason: 'The model did not answer' } : {}) })
        .where('draft_version_id', '=', versionId)
        .where('check_key', '=', check_key)
        .execute();
    });
  const events = async (name: string) => (await app.events()).filter((event) => event.name === name);
  return {
    app,
    did,
    build,
    clock,
    org_id,
    product,
    place,
    whole,
    account,
    placeWith,
    accountWith,
    draft,
    post,
    proposal,
    propose,
    standing,
    asWorker,
    sweep,
    row,
    standingRow,
    change,
    recheck,
    flag,
    events,
    owner: free(app.as.owner),
    admin: free(app.as.admin),
    member: free(app.as.member),
    viewer: free(app.as.viewer),
    agent: free(app.agent.operate),
    supervisor: free(app.platformAgent('supervisor', { productId: product.id })),
  };
}
export type ReleaseWorld = Awaited<ReturnType<typeof createReleaseWorld>>;
