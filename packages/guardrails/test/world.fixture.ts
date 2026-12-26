/** Codonic with its product Pad, a place, an account and drafts, and the calls that the tests make. */
import type { ApiCaller, JobToQueue, ModelAsk, ModelPort, PortCall } from '@superseo/api-contract/ports';
import { ModelError, type ModelErrorKind } from '@superseo/api-contract/ports';
import { type Caller, json, type Trx } from '@superseo/db';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds, fixedId } from '@superseo/testing';
import type { Build } from '@superseo/testing/builders/build';
import { buildFact, buildNameRule, buildProduct } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { codonic, createFakeMachines, people, seedWorld } from '@superseo/testing/world';
import { createGuardrails } from '../src/index.ts';

export const honest =
  'I make Pad, a reader for the iPad. It shows your notes beside the page of a PDF. What do you use to read long papers?';

const day = 86_400_000;

/** A model whose answers a test sets, and which keeps what it was asked. */
export function createModel() {
  const asked: Omit<ModelAsk<unknown>, 'output'>[] = [];
  let claims: unknown = { claims: [] };
  let review: unknown = { result: 'pass', problems: [] };
  let second: unknown = { answer: 'agree', reason: 'It is what was asked for.', words: [] };
  let words: unknown = { texts: [], names: [], addresses: [], domains: [] };
  let embedding: number[] | null = [1, 0, 0];
  const failing = new Map<string, ModelErrorKind>();
  let provider = 'google';
  const model: ModelPort = {
    async ask(given) {
      asked.push(given);
      const fails = failing.get(given.task);
      if (fails !== undefined) throw new ModelError(fails, 'The test says so');
      const answer =
        given.task === 'guard.claims'
          ? claims
          : given.task === 'guard.asset'
            ? words
            : given.task === 'reviewer.second'
              ? second
              : review;
      return {
        output: given.output.parse(answer),
        provider,
        cost_micros: 10,
        call_id: fixedId('call', given.task),
      };
    },
    async embed({ texts }) {
      if (embedding === null) throw new ModelError('overloaded', 'The test says so');
      return { model: 'embed-a', vectors: texts.map(() => embedding ?? []) };
    },
  };
  return {
    model,
    asked,
    tasks: () => asked.map(({ task }) => task),
    answer: {
      claims: (given: unknown) => {
        claims = given;
      },
      review: (given: unknown) => {
        review = given;
      },
      second: (given: unknown) => {
        second = given;
      },
      words: (given: unknown) => {
        words = given;
      },
      embedding: (given: number[] | null) => {
        embedding = given;
      },
      provider: (given: string) => {
        provider = given;
      },
      fail: (task: string, kind: ModelErrorKind) => void failing.set(task, kind),
      up: () => failing.clear(),
    },
  };
}

export async function createWorld() {
  const clock = createTestClock();
  const ids = createTestIds();
  const db: TestDatabase = await createTestDatabase({ clock });
  const { build } = await seedWorld(db.owner, clock);
  const org_id = codonic.id;
  const product = await buildProduct(build, { org_id, name: 'Pad' });
  const fact = await buildFact(build, {
    org_id,
    product_id: product.id,
    statement: 'Pad shows your notes beside the page of a PDF.',
    state: 'confirmed',
  });
  await buildNameRule(build, { org_id, product_id: product.id, spelling: 'Pad' });
  const network = await buildVenue(build, {
    network: 'reddit',
    name: 'Reddit',
    hosts: ['reddit.com'],
    text_tier: 'draft_ok',
    verify_state: 'verified',
  } as never);
  const place = (community: string, more: Record<string, unknown> = {}) =>
    buildVenue(build, {
      network: 'reddit',
      community,
      name: `r/${community}`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      ...more,
    } as never);
  const ipad = await place('ipad');
  const account = await build.row('accounts', {
    org_id,
    venue_id: network.id,
    handle: 'dana_builds',
    created_on: '2021-04-02',
    karma: 4200,
    standing: 'good',
    recent_activity: { days: 30, posts: 60, promotional: 2 },
    activity_read_at: build.at(-day),
  });

  const queued: (JobToQueue & { org_id: string | null })[] = [];
  const emitted: { name: string; kind: string; id: string }[] = [];
  const machines = createFakeMachines();
  const fake = createModel();
  /** Its videos hold no picture that can be read. */
  const guardrails = createGuardrails({
    model: fake.model,
    machines,
    framesOf: async () => ({ files: [], done: async () => {} }),
  });
  const removed: string[] = [];
  /** The same, with one frame of each video. */
  const framed = createGuardrails({
    model: fake.model,
    machines,
    framesOf: async (_, { id }) => {
      const files = [fixedId('frame', id)];
      return { files, done: async () => void removed.push(...files) };
    },
  });

  async function as<Result>(
    caller: ApiCaller,
    operation: string,
    work: (call: PortCall<Trx>) => Promise<Result>,
  ): Promise<Result> {
    const orgId = caller.orgId ?? null;
    const database: Caller = {
      kind: caller.kind,
      app: 'app',
      orgId,
      ...('role' in caller && caller.role !== null ? { role: caller.role } : {}),
      ...('identityId' in caller ? { identityId: caller.identityId } : {}),
    } as Caller;
    return db.api.transaction(database, (trx) =>
      work({
        trx,
        caller,
        operation,
        orgId,
        clock,
        ids,
        async emit({ name, record }) {
          emitted.push({ name, kind: record.kind, id: record.id });
          return emitted.length;
        },
        async enqueue(job) {
          queued.push({ ...job, org_id: orgId });
        },
      }),
    );
  }

  const personOf = (who: { identityId: string; membershipId: string; role: string }, orgId = org_id) =>
    ({
      kind: 'person',
      server: 'main',
      channel: 'app',
      orgId,
      identityId: who.identityId,
      membershipId: who.membershipId,
      role: who.role,
      scopeOrgIds: null,
      sessionId: fixedId('session', who.identityId),
      signedInAt: clock.now(),
    }) as unknown as ApiCaller;
  const jobOf = (orgId = org_id, jobKind = 'draft.run_checks') =>
    ({ kind: 'job', server: 'main', channel: null, orgId, jobKind }) as ApiCaller;
  const open = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
    as(jobOf(), 'draft.run_checks', work);

  /** A draft with one version, as `draft.save` leaves it before the checks run. */
  async function draft(more: { draft?: Record<string, unknown>; version?: Record<string, unknown> } = {}) {
    const row = await build.row('drafts', {
      org_id,
      product_id: product.id,
      venue_id: ipad.id,
      account_id: account.id,
      route: 'by_hand',
      kind: 'text',
      text_kind: 'post',
      title: 'Notes beside a PDF',
      language: 'en',
      ...more.draft,
    } as never);
    const version = await nextVersion(row.id, 1, more.version);
    return { id: row.id, version_id: version.id };
  }
  const nextVersion = (draft_id: string, version: number, more: Record<string, unknown> = {}) =>
    build.row('draft_versions', {
      org_id,
      draft_id,
      version,
      author_kind: 'platform_agent',
      author_agent_type: 'writer',
      author_provider: 'anthropic',
      body: honest,
      language: 'en',
      facts_used: json([{ claim: 'It shows your notes', fact_id: fact.id }]),
      has_disclosure: true,
      ...more,
    } as never);

  const save = (version_id: string) =>
    as(personOf(people.dana), 'draft.save', (call) =>
      guardrails.check(call, { draft_version_id: version_id }),
    );
  const run = (version_id: string) => guardrails.runChecks(open, { draft_version_id: version_id });
  const rows = (version_id: string) =>
    db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('guardrail_checks').where('draft_version_id', '=', version_id).selectAll().execute(),
    );
  const results = async (version_id: string) =>
    Object.fromEntries((await rows(version_id)).map(({ check_key, result }) => [check_key, result]));
  const stateOf = (id: string) =>
    db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('drafts')
        .where('id', '=', id)
        .select(['state', 'stale_reason'])
        .executeTakeFirstOrThrow(),
    );
  const setState = (id: string, state: string) =>
    db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('drafts').set({ state }).where('id', '=', id).execute(),
    );

  return {
    db,
    build: build as Build,
    clock,
    ids,
    org_id,
    product,
    fact,
    network,
    ipad,
    account,
    place,
    fake,
    guardrails,
    framed,
    removed,
    queued,
    emitted,
    as,
    personOf,
    jobOf,
    open,
    draft,
    nextVersion,
    save,
    run,
    rows,
    results,
    stateOf,
    setState,
  };
}
export type World = Awaited<ReturnType<typeof createWorld>>;
