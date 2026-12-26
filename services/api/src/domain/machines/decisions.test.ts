/**
 * Decisions that do not wait for ever: the table of chapter 28 section 4 row by row, what holds a default
 * back, the undo with its limits, and the list. The operations of a person are played by one that makes the
 * change as their handlers do: by the engine, as the caller it was called with.
 */
import { type JobKind, jobs } from '@superseo/api-contract/manifest/jobs';
import { RefusedError } from '@superseo/api-contract/ops';
import type { MachineTable } from '@superseo/api-contract/ports';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type DecisionConditions, decisionConditions } from './conditions.ts';
import { type DecisionKind, decisionRecords } from './decision-records.ts';
import { waits } from './default-for.ts';
import { listDecisions } from './list-decisions.ts';
import { createDefaults, type DefaultsParts } from './take-default.ts';
import { createMachines } from './transition.ts';
import { undoDecision } from './undo-decision.ts';
import { callers, createWorld, idOf, jobCaller, orgId, type World } from './world.fixture.ts';

const hour = 3_600_000;
const day = 24 * hour;
const start = new Date(SAMPLE_NOW);
const at = (ms: number) => new Date(start.getTime() + ms);
/** The wait of 24 hours has just passed. */
const passed = at(day);
const cents = 10_000;

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world?.close());
beforeEach(() => {
  world.clock.set(start);
});
afterEach(async () => {
  await world.query(
    'update org_settings set agents_paused = false, agents_paused_at = null, default_wait_hours = 24',
  );
  await world.query('update products set paused = false, paused_at = null');
  await world.reset();
});

const byOperation = {
  'plan.item_accept': ['plan_items', 'accepted'],
  'campaign.confirm': ['campaigns', 'active'],
  'revision.accept': ['revisions', 'accepted'],
  'lesson.accept': ['org_lessons', 'applied'],
} as const;

/** The four operations, as far as a default sees them: a transaction, the engine and an answer. */
const pipeline = {
  async call({ operation, input, caller }: { operation: string; input: unknown; caller: unknown }) {
    const [table, to] = byOperation[operation as keyof typeof byOperation];
    try {
      const data = await world.as(caller as never, operation, (call) =>
        world.machines.transition(call, { table, id: (input as { id: string }).id, to }),
      );
      return { status: 'ok', data };
    } catch (error) {
      if (error instanceof RefusedError) return { status: 'refused', refusal: error.refusal };
      throw error;
    }
  },
} as unknown as DefaultsParts['pipeline'];

const defaults = (extra: Partial<DefaultsParts> = {}) =>
  createDefaults({
    database: world.db.api,
    clock: world.clock,
    ids: world.ids,
    jobs: { add: async () => undefined },
    machines: world.machines,
    pipeline,
    hard: { agents: true },
    ...extra,
  });
const take = (record_kind: DecisionKind, record_id: string, extra?: Partial<DefaultsParts>) =>
  defaults(extra).take({ org_id: orgId, record_kind, record_id });
const undo = (record_kind: string, record_id: string) =>
  world.as(callers.member, 'decision.undo', (call) =>
    undoDecision(call, world.machines, { record_kind, record_id }),
  );
const list = (filter = {}) =>
  world.as(callers.viewer, 'decision.list', (call) => listDecisions(call.trx, filter));
const asked = <Result>(work: Parameters<typeof world.as<Result>>[2], caller = callers.supervisor) =>
  world.as(caller, 'plan.item_propose', work);

/** A task that was done, with what it left at a place. */
async function wentOut(values: Record<string, unknown>): Promise<string> {
  const task_id = await world.insert('tasks', { ...values, state: 'done', completed_at: passed });
  await world.insert('placements', { task_id, url: `https://sample.example/${task_id}` });
  return task_id;
}

const nameOf = (id: string) => world.events(id).then((events) => events.map((event) => event.name));
const month = (amount_micros: number, values: Record<string, unknown> = {}) =>
  world.insert('budgets', {
    subject: 'organization',
    period: 'month',
    amount_micros,
    product_id: null,
    ...values,
  });
const spent = (cost_micros: number) =>
  world.insert('model_calls', { cost_micros, created_at: at(-hour), product_id: world.productId });

const planItem = async (facts: Partial<Parameters<typeof waits.planItem>[1]> = {}) => {
  const item = { product_id: world.productId, cost_cents: 100, needs_new_connection: false, ...facts };
  const wait = await asked((call) => waits.planItem(call, item));
  const id = await world.insert('plan_items', { title: 'Answer the thread', ...item, ...wait });
  return { id, wait };
};

async function campaign(values: Record<string, unknown> = {}) {
  const venues = (values.venues as { venue_id: string }[] | undefined) ?? [];
  const audience_id =
    (values.audience_id as string | undefined) ??
    (await world.insert('audiences', {
      name: 'Android developers',
      ...(await asked((call) => waits.audience(call, { product_id: world.productId }))),
    }));
  const wait = await asked((call) =>
    waits.campaign(call, { product_id: world.productId, audience_id, venues }),
  );
  const id = await world.insert('campaigns', {
    name: 'First answers',
    audience_id,
    ...wait,
    ...values,
    venues: JSON.stringify(venues),
  });
  return { id, audience_id, wait };
}

async function revision(facts: Record<string, unknown> = {}, action?: string) {
  const row = { discards_campaign: false, origin: 'platform', insight_ids: [idOf('insight')], ...facts };
  const wait = await asked((call) => waits.revision(call, row));
  const id = await world.insert('revisions', { ...row, ...wait, ...(action && { default_action: action }) });
  return { id, wait };
}

const setFields = {
  engines: ['chatgpt'],
  runs_per_round: 2,
  prompt_ids: [idOf('prompt')],
};
async function promptSets(second: Record<string, unknown> = {}) {
  const first = await world.insert('prompt_sets', {
    ...setFields,
    version: 1,
    state: 'released',
    released_at: at(-7 * day),
    release_requested_at: at(-8 * day),
    approval_id: await world.insert('approvals', {
      state: 'approved',
      record_kind: 'prompt_set',
      record_id: idOf('first set'),
      use_by: at(60 * day),
      leaves_at: at(-7 * day),
      decided_at: at(-7 * day),
      decided_by: world.membershipId,
      decided_session_id: idOf('session'),
      decided_channel: 'app',
    }),
  });
  await world.insert('sample_rounds', {
    prompt_set_id: first,
    state: 'closed',
    cost_micros: 50 * cents,
    estimated_cost_micros: 40 * cents,
    opens_at: at(-7 * day),
    opened_at: at(-7 * day),
    closed_at: at(-5 * day),
  });
  const id = await world.insert('prompt_sets', {
    ...setFields,
    version: 2,
    state: 'waiting_release',
    release_requested_at: start,
    created_via_login_id: null,
    ...second,
  });
  const row = await world.row('prompt_sets', id);
  const wait = await asked((call) => waits.promptSet(call, row as never));
  await world.query('update prompt_sets set answer_by = $2, default_action = $3 where id = $1', [
    id,
    wait.answer_by,
    wait.default_action,
  ]);
  return { first, id, wait };
}

/** What every default leaves behind: the mark, both events in their order, and the platform in the audit log. */
async function decided(kind: DecisionKind, id: string, own: string | null) {
  const { table, becomes } = decisionRecords[kind];
  const row = await world.row(table, id);
  expect(row).toMatchObject({ state: becomes, defaulted_at: passed });
  expect((await nameOf(id)).slice(-2)).toEqual(
    own === null ? ['decision.defaulted'] : [own, 'decision.defaulted'],
  );
  const audit = await world.query<Record<string, unknown>>(
    'select caller_kind, membership_id, identity_id, details from audit_log where record_id = $1',
    [id],
  );
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({
    caller_kind: 'job',
    membership_id: null,
    identity_id: null,
    details: { by_default: true, default_wait_hours: 24 },
  });
}

describe('the wait of the organization', () => {
  it.each([0, 24, 168])('is %i hours after the record was asked', async (hours) => {
    await world.query('update org_settings set default_wait_hours = $1', [hours]);
    const { wait } = await planItem();
    expect(wait.answer_by).toEqual(at(hours * hour));
  });

  it('stays what it was for a decision that waits, when the setting changes', async () => {
    const { id } = await planItem();
    await world.query('update org_settings set default_wait_hours = 1');
    world.clock.set(at(2 * hour));
    expect(await take('plan_item', id)).toBe('not_due');
    world.clock.set(passed);
    expect(await take('plan_item', id)).toBe('taken');
    await decided('plan_item', id, 'plan_item.accepted');
  });
});

describe('a proposed plan item', () => {
  it('is accepted inside the budget with no new connection', async () => {
    await month(10_000 * cents);
    const { id, wait } = await planItem();
    expect(wait).toEqual({ answer_by: passed, default_action: 'accept' });
    world.clock.set(new Date(passed.getTime() - 1));
    expect(await take('plan_item', id)).toBe('not_due');
    world.clock.set(passed);
    expect(await take('plan_item', id)).toBe('taken');
    await decided('plan_item', id, 'plan_item.accepted');
    expect(await take('plan_item', id)).toBe('answered');
  });

  it.each([
    ['needs a new connection', { needs_new_connection: true }],
    ['is marked as outside the budget', { is_within_budget: false }],
    ['costs more than what is left of the month', { cost_cents: 5000 }],
  ])('waits when it %s', async (_name, facts) => {
    await month(1000 * cents);
    const { id, wait } = await planItem(facts);
    expect(wait.default_action).toBe('wait');
    world.clock.set(at(60 * day));
    expect(await take('plan_item', id)).toBe('waits');
    expect((await world.row('plan_items', id)).state).toBe('proposed');
    expect(await world.events(id)).toEqual([]);
  });

  it('waits from then on when the budget was spent meanwhile', async () => {
    await month(1000 * cents);
    const { id } = await planItem();
    await spent(950 * cents);
    world.clock.set(passed);
    expect(await take('plan_item', id)).toBe('waits');
    expect(await world.row('plan_items', id)).toMatchObject({ state: 'proposed', default_action: 'wait' });
  });
});

describe('a proposed campaign and a proposed audience', () => {
  it('is accepted, and its audience is confirmed with it', async () => {
    const { id, audience_id, wait } = await campaign();
    expect(wait.default_action).toBe('accept');
    world.clock.set(passed);
    expect(await take('audience', audience_id)).toBe('waits');
    expect(await take('campaign', id)).toBe('taken');
    await decided('campaign', id, 'campaign.confirmed');
    expect(await world.row('audiences', audience_id)).toMatchObject({
      state: 'confirmed',
      defaulted_at: passed,
      confirmed_by: null,
    });
  });

  it('is accepted as an audience alone', async () => {
    const wait = await asked((call) => waits.audience(call, { product_id: world.productId }));
    const id = await world.insert('audiences', { ...wait });
    world.clock.set(passed);
    expect(await take('audience', id)).toBe('taken');
    await decided('audience', id, null);
  });

  it('waits when a place needs an account that is not there', async () => {
    const venue_id = await world.insert('venues', { post_route: 'api' });
    const { wait } = await campaign({ venues: [{ venue_id }] });
    expect(wait.default_action).toBe('wait');
  });

  it('needs no account for a place that a person posts to by hand', async () => {
    const venue_id = await world.insert('venues', { post_route: 'by_hand' });
    expect((await campaign({ venues: [{ venue_id }] })).wait.default_action).toBe('accept');
  });

  it('waits when the month has nothing left', async () => {
    await month(100 * cents);
    await spent(100 * cents);
    expect((await campaign()).wait.default_action).toBe('wait');
  });
});

describe('a proposed revision', () => {
  it('is accepted', async () => {
    const { id, wait } = await revision();
    expect(wait.default_action).toBe('accept');
    world.clock.set(passed);
    expect(await take('revision', id)).toBe('taken');
    await decided('revision', id, 'revision.accepted');
  });

  it('that discards a campaign keeps waiting', async () => {
    const { id, wait } = await revision({ discards_campaign: true });
    expect(wait.default_action).toBe('wait');
    world.clock.set(at(30 * day));
    expect(await take('revision', id)).toBe('waits');
  });

  it('that a person disputes or discusses is not decided in their place', async () => {
    const { id } = await revision();
    await world.as(callers.member, 'revision.discuss', (call) =>
      world.machines.transition(call, { table: 'revisions', id, to: 'in_discussion' }),
    );
    world.clock.set(passed);
    expect(await take('revision', id)).toBe('answered');
    expect((await world.row('revisions', id)).default_action).toBe('wait');

    const { id: item } = await planItem();
    await world.as(callers.member, 'plan.item_dispute', (call) =>
      world.machines.transition(call, {
        table: 'plan_items',
        id: item,
        to: 'disputed',
        set: { dispute_reason: 'Not this month' },
      }),
    );
    expect((await world.row('plan_items', item)).default_action).toBe('wait');
  });
});

describe('a lesson', () => {
  const lesson = async (rests_on_outside_text: boolean, caller = callers.supervisor) => {
    const wait = await asked((call) => waits.lesson(call, { rests_on_outside_text }), caller);
    return { wait, id: await world.insert('org_lessons', { rests_on_outside_text, ...wait }) };
  };

  it('that does not rest on text from outside is applied', async () => {
    const { id, wait } = await lesson(false);
    expect(wait.default_action).toBe('apply');
    world.clock.set(passed);
    expect(await take('org_lesson', id)).toBe('taken');
    await decided('org_lesson', id, 'lesson.applied');
    expect((await world.row('org_lessons', id)).applied_by).toBeNull();
  });

  it('that rests on text from outside keeps waiting', async () => {
    const { id, wait } = await lesson(true);
    expect(wait.default_action).toBe('wait');
    world.clock.set(at(27 * day));
    expect(await take('org_lesson', id)).toBe('waits');
  });

  it('that a person proposed is not the platform’s own recommendation', async () => {
    expect((await lesson(false, callers.member)).wait.default_action).toBe('wait');
    expect((await lesson(false, callers.agentOfOwner)).wait.default_action).toBe('wait');
  });
});

describe('a question about a fact', () => {
  it('stays open, and only its claim is left out of the drafts', async () => {
    const fields = await asked((call) => waits.question(call));
    const question = { id: idOf('question'), question: 'Is it free?', answered_at: null, ...fields };
    const other = { ...question, id: idOf('later'), answer_by: at(3 * day).toISOString() };
    const id = await world.insert('product_profile', { questions: JSON.stringify([question, other]) });
    const before = await world.row('product_profile', id);
    world.clock.set(passed);
    expect(await take('product_profile', id)).toBe('taken');
    expect(await take('product_profile', id)).toBe('not_due');
    const row = await world.row('product_profile', id);
    expect(row.questions).toEqual([{ ...question, defaulted_at: passed.toISOString() }, other]);
    expect(row.confirmed_at).toEqual(before.confirmed_at);
    expect(row.confirmed_at ?? null).toBeNull();
    expect(await world.query('select 1 from facts')).toEqual([]);
    expect(await nameOf(id)).toEqual(['decision.defaulted']);
    await expect(undo('product_profile', id)).rejects.toMatchObject({ refusal: { reason: 'state' } });
  });
});

describe('a prompt set', () => {
  it('that follows a released one is released under the approval of that one', async () => {
    await month(10_000 * cents);
    const { first, id, wait } = await promptSets();
    expect(wait.default_action).toBe('release');
    const request = await world.insert('approvals', {
      record_kind: 'prompt_set',
      record_id: id,
      payload_hash: 'b'.repeat(64),
    });
    world.clock.set(passed);
    expect(await take('prompt_set', id)).toBe('taken');
    // Its own request writes `approval.cancelled`: a set has no event of its own.
    await decided('prompt_set', id, null);
    const before = await world.row('prompt_sets', first);
    expect((await world.row('prompt_sets', id)).approval_id).toBe(before.approval_id);
    expect(await world.row('approvals', request)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'decided by default',
      decided_by: null,
    });
  });

  it('that is the first of its product always waits for a person', async () => {
    const id = await world.insert('prompt_sets', { ...setFields, state: 'waiting_release' });
    const row = await world.row('prompt_sets', id);
    expect((await asked((call) => waits.promptSet(call, row as never))).default_action).toBe('wait');
  });

  it.each([
    ['has other engines', { engines: ['chatgpt', 'gemini'] }],
    ['has more runs', { runs_per_round: 3 }],
    ['was written by a coding agent', { created_via_login_id: idOf('login') }],
  ])('that %s waits', async (_name, values) => {
    expect((await promptSets(values)).wait.default_action).toBe('wait');
  });

  it('that costs more than the budget has left waits', async () => {
    await month(100 * cents);
    await spent(60 * cents);
    expect((await promptSets()).wait.default_action).toBe('wait');
  });
});

describe('what is never decided by default', () => {
  it('has no default in any machine: an approval, a standing approval, a mailbox, a fact, a hand-off', async () => {
    const { isDefaultRow, stateMachines } = await import('./registry.ts');
    const tables = stateMachines.filter((one) => one.transitions.some(isDefaultRow)).map((one) => one.table);
    expect(tables.sort()).toEqual(['campaigns', 'org_lessons', 'plan_items', 'prompt_sets', 'revisions']);
  });

  it.each([
    ['approvals', 'approved', {}],
    ['standing_approvals', 'active', {}],
    ['mailboxes', 'ramping', { state: 'paused_itself' }],
    ['facts', 'confirmed', {}],
  ] as const)('%s never becomes %s by a job', async (table, to, values) => {
    const id = await world.insert(table, values);
    for (const { key } of jobs) {
      const change = world.as(
        { kind: 'job', server: 'main', channel: null, orgId, jobKind: key as JobKind },
        key,
        (call) => world.machines.transition(call, { table: table as MachineTable, id, to }),
      );
      await expect(change).rejects.toMatchObject({ refusal: { reason: 'state' } });
    }
  });

  it('refuses a kind of record that no default is for', async () => {
    await expect(take('approval' as DecisionKind, idOf('approval'))).rejects.toThrow(
      'not decided by default',
    );
  });
});

describe('what holds a default back', () => {
  it.each([
    ['the agents', 'update org_settings set agents_paused = true, agents_paused_at = $1'],
    ['the product', 'update products set paused = true, paused_at = $1'],
  ])('waits while %s are paused, and is taken when the pause ends', async (_name, pause) => {
    const { id } = await planItem();
    world.clock.set(passed);
    await world.query(pause, [start]);
    expect(await take('plan_item', id)).toBe('paused');
    expect((await world.row('plan_items', id)).default_action).toBe('accept');
    await world.query('update org_settings set agents_paused = false, agents_paused_at = null');
    await world.query('update products set paused = false, paused_at = null');
    expect(await take('plan_item', id)).toBe('taken');
  });

  it('waits while AGENTS is off, for a record of every kind and in the engine too', async () => {
    const { id } = await planItem();
    const audience = await world.insert('audiences', {
      ...(await asked((call) => waits.audience(call, { product_id: world.productId }))),
    });
    world.clock.set(passed);
    const hard = { agents: false };
    expect(await take('plan_item', id, { hard })).toBe('paused');
    expect(await take('audience', audience, { hard })).toBe('paused');
    expect(await world.row('audiences', audience)).toMatchObject({ state: 'proposed', defaulted_at: null });
    const machines = createMachines({ hard });
    await expect(
      world.as(jobCaller('decision.default'), 'plan.item_accept', (call) =>
        machines.transition(call, { table: 'plan_items', id, to: 'accepted' }),
      ),
    ).rejects.toThrow('The agents are paused');
    expect(await take('plan_item', id)).toBe('taken');
    expect(await take('audience', audience)).toBe('taken');
  });

  it('never confirms with a campaign an audience that a person took back', async () => {
    const audience_id = await world.insert('audiences', {
      ...(await asked((call) => waits.audience(call, { product_id: world.productId }))),
    });
    const { id } = await campaign({ audience_id });
    await world.query("update audiences set default_action = 'wait' where id = $1", [audience_id]);
    world.clock.set(passed);
    expect(
      await take('campaign', id, { conditions: { ...decisionConditions, campaign: async () => true } }),
    ).toBe('answered');
    expect(await take('campaign', id)).toBe('waits');
    expect(await world.row('campaigns', id)).toMatchObject({ state: 'proposed', default_action: 'wait' });
    expect(await world.row('audiences', audience_id)).toMatchObject({
      state: 'proposed',
      defaulted_at: null,
    });
    // Nor is a campaign that is proposed on it now told that it will be decided by default.
    const again = await asked((call) =>
      waits.campaign(call, { product_id: world.productId, audience_id, venues: [] }),
    );
    expect(again.default_action).toBe('wait');
  });

  it('decides nothing when what it rests on cannot be read', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    const conditions: DecisionConditions = {
      ...decisionConditions,
      planItem: () => Promise.reject(new Error('no answer')),
    };
    expect(await take('plan_item', id, { conditions })).toBe('cannot_check');
    expect(await world.row('plan_items', id)).toMatchObject({ state: 'proposed', default_action: 'accept' });
  });

  it('lets the person who answers in the same minute win', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    let answered: () => void = () => undefined;
    const open = new Promise<void>((done) => {
      answered = done;
    });
    let locked: () => void = () => undefined;
    const hasLock = new Promise<void>((done) => {
      locked = done;
    });
    const person = world.as(callers.member, 'plan.item_accept', async (call) => {
      await world.machines.transition(call, { table: 'plan_items', id, to: 'accepted' });
      locked();
      await open;
    });
    await hasLock;
    const taken = take('plan_item', id);
    const waiting = () =>
      world.query(
        "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
    await expect.poll(async () => (await waiting()).length).toBe(1);
    answered();
    await person;
    expect(await taken).toBe('answered');
    expect(await world.row('plan_items', id)).toMatchObject({
      state: 'accepted',
      defaulted_at: null,
      accepted_by: world.membershipId,
    });
    expect(await nameOf(id)).toEqual(['plan_item.accepted']);
  });

  it('is taken once when two workers have it', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    const outcomes = await Promise.all([take('plan_item', id), take('plan_item', id)]);
    expect(outcomes.sort()).toEqual(['answered', 'taken']);
    expect(await nameOf(id)).toEqual(['plan_item.accepted', 'decision.defaulted']);
  });
});

describe('the undo', () => {
  const refused = (work: Promise<unknown>, operation?: string) =>
    expect(work).rejects.toMatchObject({
      refusal: { reason: 'state', ...(operation && { next: { operation } }) },
    });

  it('lets a plan item wait again, cancels its tasks, and is never decided by default a second time', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    await take('plan_item', id);
    const task = await world.insert('tasks', { plan_item_id: id });
    const undone = await undo('plan_item', id);
    expect(undone).toMatchObject({ state: 'proposed', cancelled_task_ids: [task] });
    expect(await world.row('plan_items', id)).toMatchObject({
      state: 'proposed',
      defaulted_at: null,
      default_action: 'wait',
    });
    expect((await world.row('tasks', task)).state).toBe('cancelled');
    expect((await nameOf(id)).at(-1)).toBe('decision.undone');
    world.clock.set(at(40 * day));
    expect(await take('plan_item', id)).toBe('waits');
    await refused(undo('plan_item', id));
  });

  it('is refused for what a person decided', async () => {
    const { id } = await planItem();
    await world.as(callers.member, 'plan.item_accept', (call) =>
      world.machines.transition(call, { table: 'plan_items', id, to: 'accepted' }),
    );
    await refused(undo('plan_item', id));
  });

  it('is refused to a viewer', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    await take('plan_item', id);
    const viewer = world.as(callers.viewer, 'decision.undo', (call) =>
      undoDecision(call, world.machines, { record_kind: 'plan_item', record_id: id }),
    );
    await refused(viewer);
  });

  it('ends for a plan item when one of its tasks went out', async () => {
    const { id } = await planItem();
    world.clock.set(passed);
    await take('plan_item', id);
    await wentOut({ plan_item_id: id });
    await refused(undo('plan_item', id), 'plan.item_withdraw');
  });

  it('is open for a campaign until its first item has left', async () => {
    const { id, audience_id } = await campaign();
    world.clock.set(passed);
    await take('campaign', id);
    const task_id = await world.insert('tasks', { campaign_id: id });
    await undo('campaign', id);
    expect((await world.row('campaigns', id)).state).toBe('proposed');
    expect(await world.row('audiences', audience_id)).toMatchObject({
      state: 'proposed',
      default_action: 'wait',
    });
    expect((await world.row('tasks', task_id)).state).toBe('cancelled');

    const second = await campaign();
    world.clock.set(at(2 * day));
    expect(await take('campaign', second.id)).toBe('taken');
    await wentOut({ campaign_id: second.id });
    await refused(undo('campaign', second.id), 'campaign.pause');
    expect((await world.row('campaigns', second.id)).state).toBe('active');
  });

  it('is open for a revision until a task that it added went out', async () => {
    const { id } = await revision();
    world.clock.set(passed);
    await take('revision', id);
    const added = await world.insert('tasks', { record_kind: 'revision', record_id: id });
    await wentOut({ record_kind: 'revision', record_id: id });
    await refused(undo('revision', id), 'revision.propose');
    await world.clear('placements');
    expect(await undo('revision', id)).toMatchObject({ cancelled_task_ids: [added] });
  });

  it('is always open for a lesson, and takes its change out of the instructions', async () => {
    const wait = await asked((call) => waits.lesson(call, { rests_on_outside_text: false }));
    const instruction_id = await world.insert('instructions', { current_version_id: null });
    const kept = { id: idOf('kept'), rule: 'Answer first', version: 1 };
    const learned = { id: idOf('learned'), rule: 'Name the version of Android', version: 1 };
    const later = { id: idOf('added later'), rule: 'Write short', version: 1 };
    const version = (number: number, state: string, items: object[]) =>
      world.insert('instruction_versions', {
        instruction_id,
        version: number,
        state,
        items: JSON.stringify(items),
        author_kind: 'lesson',
        made_current_at: at(number),
      });
    await version(1, 'superseded', [kept]);
    const instruction_version_id = await version(2, 'superseded', [kept, learned]);
    await version(3, 'current', [kept, learned, later]);
    const id = await world.insert('org_lessons', {
      rests_on_outside_text: false,
      instruction_version_id,
      ...wait,
    });
    world.clock.set(passed);
    await take('org_lesson', id);
    await undo('org_lesson', id);
    expect(await world.row('org_lessons', id)).toMatchObject({ state: 'proposed', applied_at: null });
    const versions = await world.query<{ version: number; state: string; items: unknown }>(
      'select version, state, items from instruction_versions where instruction_id = $1 order by version desc',
      [instruction_id],
    );
    expect(versions[0]).toEqual({ version: 4, state: 'current', items: [kept, later] });
    expect(versions.filter((one) => one.state === 'current')).toHaveLength(1);
    expect((await nameOf(id)).at(-1)).toBe('decision.undone');
  });

  it('is open for a prompt set until a round opened with it', async () => {
    const { id } = await promptSets();
    world.clock.set(passed);
    await take('prompt_set', id);
    const round = await world.insert('sample_rounds', {
      prompt_set_id: id,
      state: 'open',
      opened_at: passed,
      opens_at: passed,
    });
    await refused(undo('prompt_set', id));
    await world.query("update sample_rounds set state = 'planned', opened_at = null where id = $1", [round]);
    await undo('prompt_set', id);
    expect(await world.row('prompt_sets', id)).toMatchObject({
      state: 'waiting_release',
      approval_id: null,
      default_action: 'wait',
    });
  });

  it('is open for an audience until a campaign works on it', async () => {
    const wait = await asked((call) => waits.audience(call, { product_id: world.productId }));
    const id = await world.insert('audiences', { ...wait });
    world.clock.set(passed);
    await take('audience', id);
    const user = await world.insert('campaigns', { audience_id: id, state: 'active', confirmed_at: passed });
    await refused(undo('audience', id), 'campaign.pause');
    await world.query("update campaigns set state = 'discarded', discarded_at = $2 where id = $1", [
      user,
      passed,
    ]);
    expect(await undo('audience', id)).toMatchObject({ state: 'proposed' });
  });
});

describe('the list', () => {
  it('has every waiting decision with its time and its default, and what was decided without a person', async () => {
    const { id: item } = await planItem();
    const { id: other, wait } = await revision({ discards_campaign: true });
    const taken = await planItem();
    const gone = await planItem();
    await world.query('update plan_items set answer_by = $1 where id = any($2)', [
      start,
      [taken.id, gone.id],
    ]);
    await take('plan_item', taken.id);
    await take('plan_item', gone.id);
    await wentOut({ plan_item_id: gone.id });
    const question = {
      id: idOf('question'),
      question: 'Is it free?',
      answered_at: null,
      ...(await asked((call) => waits.question(call))),
    };
    const profile = await world.insert('product_profile', { questions: JSON.stringify([question]) });

    const { waiting, defaulted } = await list();
    expect(waiting.map((one) => [one.record_kind, one.record_id, one.default_action])).toEqual([
      ['plan_item', item, 'accept'],
      ['product_profile', profile, 'write_without'],
      ['revision', other, 'wait'],
    ]);
    expect(waiting[0]).toMatchObject({ answer_by: passed, decided_by: 'plan.item_accept' });
    expect(waiting[2]?.answer_by).toEqual(wait.answer_by);
    const byId = new Map(defaulted.map((one) => [one.record_id, one]));
    expect(byId.get(taken.id)).toMatchObject({
      can_undo: true,
      operation: 'decision.undo',
      defaulted_at: start,
    });
    expect(byId.get(gone.id)).toMatchObject({ can_undo: false, operation: 'plan.item_withdraw' });

    expect((await list({ product_id: idOf('another product') })).waiting).toEqual([]);
    expect((await list({ defaulted_since: at(day) })).defaulted).toEqual([]);
  });
});
