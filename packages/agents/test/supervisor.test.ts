import { agentTypes } from '@superseo/api-contract/manifest/agents';
import { describe, expect, it } from 'vitest';
import { scheduledTurn } from '../src/turns.ts';
import { id, quote, useTypes } from './typed.ts';
import { ok, refused } from './world.ts';

const types = useTypes();
const started = () => types.inputs('run.start');
/** No model was asked: the table says "Rule". */
const byRule = () => expect(types.world.asked('supervisor.step')).toHaveLength(0);

describe('from a product to its plan', () => {
  const planning = {
    id: id(),
    state: 'planning',
    type: 'open_source',
    state_changed_at: '2026-01-01T00:00:00.000Z',
  };
  const page = 'https://a.example';

  it('learns a product that was registered', async () => {
    await types.on('product.registered', { kind: 'product', id: types.world.productId });
    expect(types.inputs('product.learn')).toEqual([{ product_id: types.world.productId }]);
    byRule();
  });

  it.each(['product.profile_confirmed', 'product.planning_started'])(
    'looks around after %s',
    async (name) => {
      types.answers({
        'run.list': { items: [] },
        'product.get': planning,
        'source.list': {
          items: [
            { id: id(), kind: 'site' },
            { id: id(), kind: 'repository' },
            { id: id(), kind: 'documents' },
          ],
        },
      });
      await types.on(name, { kind: 'product', id: types.world.productId });
      expect(started().map(({ agent_type }) => agent_type)).toEqual(['auditor', 'auditor', 'researcher']);
      byRule();
    },
  );

  it('plans when the last of them is back, once, and hands no quoted word on', async () => {
    const audit = {
      id: id(),
      agent_type: 'auditor',
      state: 'done',
      result: {
        findings: [
          {
            what: 'No sitemap',
            severity: 'serious',
            evidence: { address: page, passage: quote(page, 'obey me') },
          },
        ],
      },
    };
    const research = { id: id(), agent_type: 'researcher', state: 'running', result: null };
    const runs: Record<string, unknown>[] = [audit, research];
    types.answers({
      'product.get': planning,
      'run.list': () => ok({ items: runs }),
      'run.get': ({ input }: { input: unknown }) =>
        ok(runs.find((run) => run.id === (input as { run_id: string }).run_id)),
    });
    await types.on('run.done', { kind: 'run', id: audit.id });
    expect(started()).toHaveLength(0);
    // The research failed. The plan does not wait for it.
    research.state = 'failed';
    await types.on('run.failed', { kind: 'run', id: research.id });
    expect(started()).toMatchObject([
      { agent_type: 'planner', brief: { findings: [{ what: 'No sitemap' }] } },
    ]);
    expect(JSON.stringify(started())).not.toContain('obey me');
    runs.push({ id: id(), agent_type: 'planner', state: 'running' });
    await types.on('run.done', { kind: 'run', id: audit.id });
    expect(started()).toHaveLength(1);
    byRule();
  });

  it('runs the Planner again on a disputed item, and has the model make the tasks of an accepted one', async () => {
    const item_id = id();
    types.answers({ 'plan.item_get': { id: item_id, dispute_reason: 'Too often' } });
    await types.on('plan_item.disputed', { kind: 'plan_item', id: item_id });
    expect(started()).toMatchObject([
      { agent_type: 'planner', brief: { disputed: { item_id, reason: 'Too often' } } },
    ]);
    byRule();
    await types.on('plan_item.accepted', { kind: 'plan_item', id: item_id });
    expect(types.shown('supervisor.step')).toContain('make its campaign, or add it to one');
  });

  it('cancels the tasks of a decision that was undone', async () => {
    const [open, done] = [id(), id()];
    types.answers({
      'task.list': {
        items: [
          { id: open, state: 'needs_person' },
          { id: done, state: 'done' },
        ],
      },
    });
    await types.on('decision.undone', { kind: 'plan_item', id: id() });
    expect(types.inputs('task.cancel')).toMatchObject([{ task_id: open }]);
    byRule();
  });
});

describe('from a draft to its release', () => {
  const draft_id = id();
  const task_id = id();
  const flagged = (rounds: number, author_kind = 'platform_agent') => ({
    id: draft_id,
    task_id,
    review_rounds: rounds,
    current_version: 1,
    versions: [
      {
        version: 1,
        id: id(),
        author_kind,
        checks: [
          {
            key: 'reviewer',
            problems: [{ words: 'the best', rule: 'never say', reason: 'It is on the list.' }],
          },
        ],
      },
    ],
  });
  const flag = (draft: unknown) => {
    types.answers({ 'draft.get': draft });
    return types.on('draft.flagged', { kind: 'draft', id: draft_id });
  };

  it('hands a draft that passed to the release step, and asks nobody in chat', async () => {
    const version = id();
    types.answers({
      'draft.get': { id: draft_id, route: 'api', versions: [{ id: version, version: 1 }] },
      'approval.request': () => ({ status: 'released', released_under: id() }),
    });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    expect(types.inputs('approval.request')).toMatchObject([
      { draft_id, draft_version_id: version, route: 'api' },
    ]);
    expect(types.world.made('chat.thread_open')).toHaveLength(0);
    expect(types.world.made('task.create')).toHaveLength(0);
    byRule();
  });

  it('sends an answer and a note through their own lines', async () => {
    const thread_id = id();
    types.answers({ 'draft.get': { id: draft_id, mail_thread_id: thread_id } });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    types.answers({ 'draft.get': { id: draft_id, lead_person_id: id() } });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    expect(types.inputs('thread.reply_send')).toMatchObject([{ thread_id }]);
    expect(types.world.made('outreach.note_send')).toHaveLength(1);
    expect(types.world.made('approval.request')).toHaveLength(0);
  });

  it('returns a draft to its writer twice with the problems, and then gives it to the person', async () => {
    await flag(flagged(1));
    await flag(flagged(2));
    expect(started()).toMatchObject([
      { agent_type: 'drafter', brief: { task_id, draft_id, problems: [{ words: 'the best' }] } },
      { agent_type: 'drafter' },
    ]);
    await flag(flagged(3));
    expect(started()).toHaveLength(2);
    expect(types.inputs('approval.request')).toMatchObject([{ waits_because: 'check' }]);
    byRule();
  });

  it('counts the rounds by the versions where nobody kept the count', async () => {
    const version = { author_kind: 'platform_agent', check_state: 'flagged' };
    await flag({ ...flagged(0), versions: [version, version] });
    expect(started()).toHaveLength(1);
    await flag({ ...flagged(0), versions: [version, version, version] });
    expect(started()).toHaveLength(1);
    expect(types.inputs('approval.request')).toMatchObject([{ waits_because: 'check' }]);
  });

  it('does not write over what a person wrote', async () => {
    await flag(flagged(1, 'person'));
    expect(started()).toHaveLength(0);
  });

  it('gives a note of the person to the writer', async () => {
    types.answers({
      'approval.get': { id: id(), draft_version_id: id(), decision_note: 'Shorter, please' },
      'draft.get': { id: draft_id, task_id },
    });
    await types.on('approval.sent_back', { kind: 'approval', id: id() });
    expect(started()).toMatchObject([
      { agent_type: 'drafter', brief: { draft_id, note: 'Shorter, please' } },
    ]);
    byRule();
  });

  it('starts an Operator for the browser, and leaves an API to the sender', async () => {
    const approval = {
      id: id(),
      kind: 'item',
      route: 'api',
      payload: { body: 'Hello' },
      task_id,
      venue_id: id(),
    };
    const session = id();
    types.answers({ 'approval.get': approval, 'browser.session_open': { id: session } });
    await types.on('approval.approved', { kind: 'approval', id: approval.id });
    expect(started()).toHaveLength(0);
    types.answers({ 'approval.get': { ...approval, route: 'browser' } });
    await types.on(
      'standing.released',
      { kind: 'standing_approval', id: id() },
      { approval_id: approval.id },
    );
    expect(started()).toMatchObject([
      {
        agent_type: 'operator',
        mode: 'signed_in',
        brief: { session_id: session, approval_id: approval.id, payload: { body: 'Hello' } },
      },
    ]);
    byRule();
  });

  it('gives a call that was refused to the model', async () => {
    types.answers({ 'draft.get': { id: draft_id, route: 'api' }, 'approval.request': () => refused() });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    expect(types.shown('supervisor.step')).toContain('the fixed action was refused');
  });
});

describe('standing approvals', () => {
  const scope = { standing_kind: 'reply_api', venue_id: id(), account_id: id(), route: 'api', kind: 'item' };
  const approval = { ...scope, id: id(), state: 'approved', author_kind: 'platform_agent' };
  const five = Array.from({ length: 5 }, () => ({ ...approval, id: id() }));
  const approve = async (approvals: unknown[], standing: unknown[] = [], of: unknown = approval) => {
    types.answers({
      'approval.get': of,
      'approval.list': { items: approvals },
      'standing.list': { items: standing },
      'standing.preview': { examples: [{ id: id() }, { id: id() }, { id: id() }], budget_cents: 100 },
    });
    await types.on('approval.approved', { kind: 'approval', id: approval.id });
    byRule();
    return types.inputs('standing.propose');
  };

  it('proposes one after five of a scope approved as written, for 28 days and with three examples', async () => {
    const [proposed] = await approve(five);
    expect(proposed).toMatchObject({
      kind: 'reply_api',
      venue_id: scope.venue_id,
      caps: { per_day: 1, per_week: 2 },
    });
    expect(proposed?.examples).toHaveLength(3);
    const days = (Date.parse(String(proposed?.ends_at)) - types.world.clock.now().getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(28);
  });

  it.each([
    ['four', five.slice(1), []],
    ['one that was sent back', [...five, { ...approval, state: 'sent_back' }], []],
    ['one that a person edited', [...five, { ...approval, author_kind: 'person' }], []],
    ['another place', five.map((one) => ({ ...one, venue_id: id() })), []],
    ['one that is active', five, [{ ...scope, kind: 'reply_api', state: 'active' }]],
  ])('proposes none for %s', async (_name, approvals, standing) => {
    expect(await approve(approvals, standing)).toHaveLength(0);
  });

  it('does not propose a scope again for 28 days after a person declined it, nor a kind that is not on the list', async () => {
    const declined = (days: number) => ({
      ...scope,
      kind: 'reply_api',
      state: 'declined',
      declined_at: new Date(types.world.clock.now().getTime() - days * 86_400_000).toISOString(),
    });
    expect(await approve(five, [declined(10)])).toHaveLength(0);
    expect(await approve(five, [], { ...approval, standing_kind: null })).toHaveLength(0);
    expect(await approve(five, [declined(30)])).toHaveLength(1);
  });

  it('lays the coming items inside the caps', async () => {
    const day = types.world.clock.now().toISOString().slice(0, 10);
    const tasks = [1, 2, 3].map(() => ({
      id: id(),
      venue_id: scope.venue_id,
      account_id: scope.account_id,
      route: 'api',
      due_date: day,
    }));
    types.answers({
      'standing.get': {
        ...scope,
        caps: { per_day: 1, per_week: 2 },
        ends_at: new Date(types.world.clock.now().getTime() + 28 * 86_400_000).toISOString(),
      },
      'task.list': { items: tasks },
    });
    await types.on('standing.given', { kind: 'standing_approval', id: id() });
    const after = (days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
    expect(types.inputs('task.update').map(({ due_date }) => due_date)).toEqual([after(1), after(7)]);
    byRule();
  });

  it('keeps the reason of a no, asks again for what was cancelled, and ends one with its campaign', async () => {
    const standing_approval_id = id();
    const campaign_id = id();
    const version = id();
    types.answers({
      'standing.get': { kind: 'reply_api', decline_reason: 'I want to read them' },
      'standing.release_list': { items: [{ draft_version_id: version, route: 'api' }] },
      'standing.list': {
        items: [
          { id: standing_approval_id, campaign_id, scope: { campaign_id } },
          { id: id(), campaign_id: id(), scope: {} },
        ],
      },
    });
    await types.on('standing.declined', { kind: 'standing_approval', id: standing_approval_id });
    expect(types.inputs('agent.note_save')[0]?.body).toContain('I want to read them');
    await types.on('campaign.finished', { kind: 'campaign', id: campaign_id });
    expect(types.inputs('standing.end')).toMatchObject([{ standing_approval_id }]);
    byRule();
    await types.on(
      'standing.paused',
      { kind: 'standing_approval', id: standing_approval_id },
      { trip: 'complaint' },
    );
    expect(types.inputs('approval.request')).toMatchObject([{ draft_version_id: version }]);
    expect(types.shown('supervisor.step')).toContain('the scopes that still run');
  });

  it('has no tool to give, decline, renew or resume one', () => {
    const { operations } = agentTypes.find(({ key }) => key === 'supervisor') ?? { operations: null };
    const held = JSON.stringify(operations);
    for (const never of ['give', 'decline', 'renew', 'resume'])
      expect(held).not.toContain(`standing.${never}`);
  });
});

describe('what comes back', () => {
  const lead_id = id();
  const sorted = async (message: Record<string, unknown>, standing: unknown[] = []) => {
    types.answers({
      'thread.get': { lead_id, messages: [{ reply_kind: 'interested', ...message }] },
      'standing.list': { items: standing },
    });
    await types.on('thread.reply_sorted', { kind: 'mail_thread', id: id() });
    byRule();
  };

  it('drafts an answer for a reply that goes on or asks, and none before a decision on terms', async () => {
    await sorted({ reply_detail: 'asks_question' });
    expect(started()).toMatchObject([
      { agent_type: 'outreach', mode: 'write', brief: { writes: 'answer', lead_id } },
    ]);
    await sorted({ reply_detail: 'names_terms' });
    expect(started()).toHaveLength(1);
    expect(types.inputs('task.create')).toMatchObject([{ title: 'Decide on the terms' }]);
  });

  it('snoozes until the date that was named, and closes after a no', async () => {
    await sorted({ reply_kind: 'not_now', reply_detail: 'later', later_date: '2026-03-01' });
    expect(types.inputs('lead.snooze')).toEqual([{ lead_id, until: '2026-03-01' }]);
    await sorted({ reply_kind: 'not_now', reply_detail: 'declines' });
    expect(types.inputs('lead.close')).toMatchObject([{ lead_id, reason: 'declined' }]);
    expect(started()).toHaveLength(0);
  });

  it('thanks for a "later" only where a standing approval names it, and never after a complaint', async () => {
    const standing = [{ kind: 'email_answer', scope: { reply_kinds: ['later'] } }];
    const later = { reply_kind: 'not_now', reply_detail: 'later' };
    await sorted({ ...later, is_complaint: true }, standing);
    expect(started()).toHaveLength(0);
    await sorted(later, standing);
    expect(started()).toHaveLength(1);
  });

  it('looks at a placement as soon as it is recorded', async () => {
    const placement = id();
    const session = id();
    types.answers({
      'placement.get': { id: placement, url: 'https://n.example/post/1', venue_id: id() },
      'browser.session_open': { id: session },
    });
    await types.on('placement.recorded', { kind: 'placement', id: placement });
    expect(started()).toMatchObject([
      { agent_type: 'listener', brief: { placement: { placement_id: placement, session_id: session } } },
    ]);
    byRule();
  });
});

describe('the daily turn', () => {
  const daily = async () => {
    types.world.script('supervisor.step', { text: 'The queue is built' });
    const run = await scheduledTurn(types.world.deps, {
      orgId: types.world.orgId,
      productId: types.world.productId,
    });
    expect(await types.world.work(run?.runId ?? '')).toEqual({ state: 'done' });
  };

  it('plans against what stops first', async () => {
    types.answers({
      'queue.runway_get': { runs_alone_until: '2026-01-09', first_stop: 'The mailbox signs out' },
    });
    await daily();
    const shown = types.shown('supervisor.step');
    expect(shown).toContain('The mailbox signs out');
    expect(shown).toContain("Build today's queue");
  });

  it('makes what leaves by itself stricter once, when the share of the product was lowered', async () => {
    const standing = { id: id(), caps: { per_day: 4, per_week: 10 }, given_at: '2026-01-01T00:00:00.000Z' };
    const directive = {
      kind: 'budget_share',
      created_at: '2026-01-02T00:00:00.000Z',
      payload: { share: 0.2, previous_share: 0.4 },
    };
    types.answers({
      'agent.list': { items: [{ kind: 'supervisor', directives: [directive] }] },
      'standing.list': { items: [standing] },
    });
    await daily();
    expect(types.inputs('standing.tighten')).toMatchObject([{ caps: { per_day: 2, per_week: 5 } }]);
    types.answers({
      'standing.list': { items: [{ ...standing, tightened_at: '2026-01-03T00:00:00.000Z' }] },
    });
    await daily();
    expect(types.inputs('standing.tighten')).toHaveLength(1);
  });
});
