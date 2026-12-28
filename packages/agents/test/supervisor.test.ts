import { agentTypes } from '@superseo/api-contract/manifest/agents';
import { describe, expect, it } from 'vitest';
import { scheduledTurn } from '../src/turns.ts';
import { id, inPages, quote, useTypes } from './typed.ts';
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
      const [site, repository] = [id(), id()];
      types.answers({
        'run.list': { items: [] },
        // Somebody asked for this one a moment ago.
        'source.audit_start': () => refused('state'),
        'product.get': planning,
        'source.list': {
          items: [
            { id: site, kind: 'site' },
            { id: repository, kind: 'repository' },
            { id: id(), kind: 'documents' },
          ],
        },
      });
      await types.on(name, { kind: 'product', id: types.world.productId });
      // The audit is a record of its own, which the findings are kept in.
      expect(types.inputs('source.audit_start')).toEqual([
        { source_id: site, engine: 'search' },
        { source_id: repository, engine: 'oss' },
      ]);
      expect(started().map(({ agent_type }) => agent_type)).toEqual(['researcher']);
      byRule();
    },
  );

  it.each(['source.add', 'source.update'])(
    'has a source read that nobody read yet after %s',
    async (name) => {
      const [fresh, known] = [id(), id()];
      types.answers({
        'source.list': {
          items: [
            { id: fresh, read_state: 'pending' },
            { id: known, read_state: 'read' },
          ],
        },
      });
      await types.on(name, { kind: 'source', id: known });
      expect(types.inputs('product.learn')).toEqual([]);
      await types.on(name, { kind: 'source', id: fresh });
      expect(types.inputs('product.learn')).toEqual([
        { product_id: types.world.productId, source_id: fresh },
      ]);
      byRule();
    },
  );

  describe('while a Learner reads', () => {
    const [run, first, second, third] = [id(), id(), id(), id()];
    /** One Learner at a time, and the memory of the supervisor. */
    const learning = (sources: string[], isReading = false) => {
      const state = { isReading, note: null as string | null };
      types.answers({
        // A repository says pending also after it was read, and after it could not be read.
        'source.list': { items: sources.map((of) => ({ id: of, read_state: 'pending' })) },
        'product.learn': () => {
          if (state.isReading) return refused('state');
          state.isReading = true;
          return ok({ was_running: false });
        },
        'agent.note_list': () =>
          ok({
            items: [
              { note_id: id(), body: `A note about ${first}` },
              ...(state.note === null ? [] : [{ note_id: run, body: state.note }]),
            ],
          }),
        'agent.note_save': ({ input }: { input: unknown }) => {
          state.note = (input as { body: string }).body;
          return ok({ note_id: run, body: state.note });
        },
        'run.get': { id: run, agent_type: 'learner', state: 'done' },
      });
      return state;
    };
    const comes = (name: string, of: string) =>
      types.world.emit({
        name,
        record: { kind: 'product_source', id: of },
        product_id: types.world.productId,
        params: {},
      } as never);
    const ends = async (state: { isReading: boolean }, name = 'run.done') => {
      state.isReading = false;
      await types.on(name, { kind: 'run', id: run });
    };
    const learned = () => types.inputs('product.learn').map(({ source_id }) => source_id);

    it('reads every source of a burst, one after the other, and each of them once', async () => {
      const state = learning([first, second, third]);
      await comes('source.add', first);
      await comes('source.add', second);
      await types.on('source.add', { kind: 'product_source', id: third });
      expect(learned()).toEqual([first, second, third]);
      types.world.calls.length = 0;
      await ends(state);
      expect(learned()).toEqual([second]);
      // One that could not be read is not tried again, and keeps no other one waiting.
      await ends(state, 'run.failed');
      expect(learned()).toEqual([second, third]);
      await ends(state);
      expect(learned()).toEqual([second, third]);
      expect(state.note).toBe('Sources that wait until the Learner is done: none.');
      byRule();
    });

    it('reads one again that was changed while it was read', async () => {
      const state = learning([first], true);
      await types.on('source.update', { kind: 'product_source', id: first });
      types.world.calls.length = 0;
      await ends(state);
      await ends(state);
      expect(learned()).toEqual([first]);
      byRule();
    });

    it('keeps what waits where a person started another one since, and forgets what was removed', async () => {
      const state = learning([second], true);
      await comes('source.add', second);
      await types.on('source.add', { kind: 'product_source', id: second });
      state.note = `${state.note} ${first}`;
      await types.on('run.done', { kind: 'run', id: run });
      expect(state.note).toContain(second);
      expect(state.note).not.toContain(first);
      types.world.calls.length = 0;
      await ends(state);
      expect(learned()).toEqual([second]);
      byRule();
    });

    it('has the model look where the agents may not start one, and keeps the source', async () => {
      const state = learning([first], true);
      await types.on('source.add', { kind: 'product_source', id: first });
      types.answers({
        'product.learn': () => ({ status: 'refused', refusal: { reason: 'budget', next: null } }),
      });
      await ends(state);
      expect(types.world.asked('supervisor.step')).toHaveLength(1);
      expect(state.note).toContain(first);
    });
  });

  it('is not woken by the end of its own turn', async () => {
    await types.on('product.registered', { kind: 'product', id: types.world.productId });
    const turns = () =>
      types.world.query((trx) =>
        trx
          .selectFrom('runs')
          .select(({ fn }) => fn.countAll<string>().as('runs'))
          .where('agent_type', '=', 'supervisor')
          .executeTakeFirstOrThrow(),
      );
    const before = await turns();
    for (let minute = 0; minute < 3; minute += 1) {
      await types.world.clock.advance(60_000);
      await types.world.drain();
    }
    expect(await turns()).toEqual(before);
  });

  describe('the pictures of a recorded scene', () => {
    const [script, run, session, task] = [id(), id(), id(), id()];
    const file = (state: string, run_id = run) => ({ file_id: id(), name: state, state, run_id });
    const answers = (state: string, files: unknown[]) =>
      types.answers({
        'browser.session_get': { id: session, state, task: { id: task }, run_id: run },
        'task.get': {
          id: task,
          kind: 'stores.asset_capture',
          record: { kind: 'capture_script', id: script },
        },
        // Another session recorded the other sizes of the scene, under a run of its own.
        'asset.capture_plan_get': {
          scenes: [{ id: script, name: 'The first page', last_run: { run_id: id() } }],
        },
        'file.list': { items: files },
      });
    const saved = () => types.inputs('asset.save').map(({ content }) => content);
    const made = ({ file_id }: { file_id: string }) => ({ file_id, made_how: 'captured' });
    const endings = ['session.finished', 'session.stopped', 'session.failed'];

    it.each(endings)('are kept after %s', async (name) => {
      const good = [file('ready'), file('ready')];
      answers(name.slice(8), [...good, file('ready', id())]);
      await types.on(name, { kind: 'browser_session', id: session });
      expect(saved()).toEqual(good.map(made));
      byRule();
    });

    it.each(endings)('are kept after %s where one is missing, which the model is told', async (name) => {
      const good = file('ready');
      const lost = { ...file('failed'), failed_reason: 'The session ended before it was recorded.' };
      answers(name.slice(8), [good, lost]);
      await types.on(name, { kind: 'browser_session', id: session });
      expect(saved()).toEqual([made(good)]);
      expect(types.world.asked('supervisor.step')).toHaveLength(1);
      const shown = types.shown('supervisor.step');
      for (const said of ['The first page', lost.file_id, lost.failed_reason, 'make one task for them'])
        expect(shown).toContain(said);
      expect(shown).not.toContain('the fixed action was refused');
    });

    it('are none of a session that recorded no scene', async () => {
      types.answers({ 'browser.session_get': { id: session, state: 'failed', task: null } });
      await types.on('session.failed', { kind: 'browser_session', id: session });
      expect(saved()).toEqual([]);
      byRule();
    });
  });

  it('has the Analyst answer an objection', async () => {
    const [disputed_insight_id, check, test] = [id(), id(), id()];
    const reading = { id: id(), block_start: '2025-12-01', block_end: '2025-12-28' };
    types.answers({
      'insight.get': { id: disputed_insight_id, campaign_id: null, reading },
      'metric.check_list': {
        items: [
          {
            id: check,
            check: 'search.indexed',
            description: 'The guide is indexed',
            result: 'fired',
            checked_at: '2025-12-20T10:00:00.000Z',
          },
        ],
      },
      'store.experiment_list': {
        items: [
          {
            id: test,
            store: 'google_play',
            locale: 'en-US',
            element: 'icon',
            read_after: '2025-12-10',
            result: { difference_percent: { low: 1, high: 4 } },
          },
          { id: id(), store: 'google_play', locale: 'de', element: 'icon', read_after: '2999-01-01' },
        ],
      },
    });
    await types.on('insight.disputed', { kind: 'insight', id: disputed_insight_id });
    expect(started()).toMatchObject([
      {
        agent_type: 'analyst',
        brief: {
          disputed_insight_id,
          window: { from: '2025-12-01', to: '2025-12-28' },
          checks: [{ id: check, result: 'it happened', on: '2025-12-20' }],
          tests: [{ id: test, on: '2025-12-10' }],
        },
      },
    ]);
    expect(types.inputs('metric.check_list')).toMatchObject([{ from: '2025-12-01', to: '2025-12-28' }]);
    byRule();
  });

  it('plans when the last of them is back, once, and hands no quoted word on', async () => {
    const audit = {
      id: id(),
      agent_type: 'auditor',
      state: 'done',
      result: {
        findings: [
          { what: 'The title is there', result: 'pass', severity: 'note', evidence: { address: page } },
          {
            what: 'No sitemap',
            result: 'fail',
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
      'run.list': () => ok({ items: runs.map(({ result: _result, ...run }) => run) }),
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

  it('has the model read why a Planner proposed nothing, and nothing more of one that did', async () => {
    const run = id();
    const why = 'The list asks for 30 days of age.';
    const result = { items: [], left_out: [{ what: 'A list', why }], research_needed: [] };
    types.answers({
      'run.get': { id: run, agent_type: 'planner', state: 'done', result },
      'product.get': { ...planning, state: 'planned' },
    });
    await types.on('run.done', { kind: 'run', id: run });
    byRule();
    types.answers({ 'product.get': planning });
    await types.on('run.done', { kind: 'run', id: run });
    expect(types.shown('supervisor.step')).toContain('it proposed nothing, so the product has no plan');
    expect(types.shown('supervisor.step')).toContain(why);
    expect(started()).toHaveLength(0);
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

  it('cancels every one of them, also past the first page', async () => {
    const tasks = Array.from({ length: 101 }, () => ({ id: id(), state: 'scheduled' }));
    types.answers({ 'task.list': inPages(tasks) });
    await types.on('decision.undone', { kind: 'campaign', id: id() });
    expect(types.inputs('task.cancel').map(({ task_id }) => task_id)).toEqual(tasks.map((one) => one.id));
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

  it('leaves a draft with no version to the model, and asks for nothing', async () => {
    types.answers({ 'draft.get': { id: draft_id, route: 'api', versions: [] } });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    expect(types.world.made('approval.request')).toHaveLength(0);
    expect(types.world.asked('supervisor.step')).toHaveLength(1);
  });

  it('sends an answer and a note through their own lines', async () => {
    const thread_id = id();
    const versions = [{ id: id(), version: 1 }];
    types.answers({ 'draft.get': { id: draft_id, mail_thread_id: thread_id, versions } });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    types.answers({ 'draft.get': { id: draft_id, lead_person_id: id(), versions } });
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

  it('starts the writer of a draft that belongs to no campaign, and names the campaign of one that does', async () => {
    const campaign_id = id();
    await flag({ ...flagged(1), campaign_id: null });
    await flag({ ...flagged(1), campaign_id });
    const [without, within] = started();
    expect(without).not.toHaveProperty('campaign_id');
    expect(within).toMatchObject({ campaign_id });
    byRule();
  });

  it('counts the rounds by the versions where nobody kept the count', async () => {
    const version = { id: id(), author_kind: 'platform_agent', check_state: 'flagged' };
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

  it('does not call venue.get when starting an Operator for a browser approval with no venue', async () => {
    const approval = {
      id: id(),
      kind: 'item',
      route: 'browser',
      payload: { body: 'Hello' },
      task_id,
      venue_id: null,
    };
    const session = id();
    types.answers({ 'approval.get': approval, 'browser.session_open': { id: session } });
    await types.on(
      'standing.released',
      { kind: 'standing_approval', id: id() },
      { approval_id: approval.id },
    );
    expect(types.world.made('venue.get')).toHaveLength(0);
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
    types.answers({
      'draft.get': { id: draft_id, route: 'api', versions: [{ id: id(), version: 1 }] },
      'approval.request': () => refused(),
    });
    await types.on('draft.ready', { kind: 'draft', id: draft_id });
    expect(types.shown('supervisor.step')).toContain('the fixed action was refused');
  });
});

describe('standing approvals', () => {
  const campaign_id = id();
  const place = { venue_id: id(), account_id: id(), mailbox_id: null, route: 'api' };
  const approval = {
    ...place,
    id: id(),
    kind: 'item',
    state: 'approved',
    author_kind: 'platform_agent',
    standing_kind: 'reply_api',
    text_kind: 'helpful_reply',
    campaign_id,
  };
  const like = (more: object, count = 5) =>
    Array.from({ length: count }, () => ({ ...approval, ...more, id: id() }));
  const five = like({});
  const scope = { text_kinds: ['helpful_reply'], campaign_id };
  const approve = async (approvals: readonly unknown[], standing: readonly unknown[] = [], of?: unknown) => {
    const about = (of ?? approvals.at(-1)) as { id: string };
    types.answers({
      'approval.get': about,
      'approval.list': { items: approvals },
      'standing.list': { items: standing },
      'standing.preview': { same_scope: null, cap_ceiling: null, budget_cents: 100 },
    });
    await types.on('approval.approved', { kind: 'approval', id: about.id });
    byRule();
    return types.inputs('standing.propose');
  };

  it('proposes one after five of a scope approved as written, for 28 days, inside the cap of the place', async () => {
    const [proposed] = await approve(five);
    expect(proposed).toMatchObject({
      ...place,
      kind: 'reply_api',
      scope,
      caps: { per_day: 1, per_week: 2 },
      budget_cents: 100,
    });
    const days = (Date.parse(String(proposed?.ends_at)) - types.world.clock.now().getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(28);
  });

  it.each([
    ['four', five.slice(1), []],
    ['one that was sent back', [{ ...approval, state: 'sent_back' }, ...five], []],
    ['one that a person edited', [{ ...approval, id: id(), author_kind: 'person' }, ...five], []],
    ['another place', [...like({ venue_id: id() }), approval], []],
    ['another campaign', [...like({ campaign_id: id() }), approval], []],
    ['one that is active', five, [{ ...place, kind: 'reply_api', state: 'active', scope }]],
    ['a kind that is on no list', like({ standing_kind: null }), []],
  ])('proposes none for %s', async (_name, approvals, standing) => {
    expect(await approve(approvals, standing)).toHaveLength(0);
  });

  it('returns early without listing approvals when the triggering approval was edited by a person', async () => {
    const edited = { ...approval, author_kind: 'person' };
    types.answers({ 'approval.get': edited });
    await types.on('approval.approved', { kind: 'approval', id: edited.id });
    expect(types.world.made('approval.list')).toHaveLength(0);
    expect(types.inputs('standing.propose')).toHaveLength(0);
    byRule();
  });

  it('does not propose a scope again for 28 days after a person declined it', async () => {
    const declined = (days: number) => ({
      ...place,
      kind: 'reply_api',
      scope,
      state: 'declined',
      declined_at: new Date(types.world.clock.now().getTime() - days * 86_400_000).toISOString(),
    });
    expect(await approve(five, [declined(10)])).toHaveLength(0);
    expect(await approve(five, [declined(30)])).toHaveLength(1);
  });

  it('names the stars and the kinds of the reviews, and none of a fault', async () => {
    const source_id = id();
    const review = (stars: number, kind: string, hostile = false) => ({
      id: id(),
      store: 'app_store',
      source_id,
      stars,
      kind,
      hostile,
    });
    const reviews = [
      review(4, 'praise'),
      review(5, 'question'),
      review(5, 'praise'),
      review(1, 'fault'),
      review(2, 'praise', true),
      review(5, 'praise'),
      review(4, 'praise'),
    ];
    types.answers({ 'store.review_list': { items: reviews } });
    const listed = reviews.map((one) => ({
      ...approval,
      id: id(),
      standing_kind: 'review_reply',
      text_kind: null,
      record: { kind: 'store_review', id: one.id },
    }));
    const listing = { store: 'app_store', product_source_id: source_id };
    // A narrower one that works does not cover this review, and is no reason to be silent.
    const narrow = {
      ...place,
      kind: 'review_reply',
      state: 'active',
      scope: { listing, star_range: { from: 5, to: 5 }, review_kinds: ['praise'] },
    };
    const [proposed] = await approve(listed, [narrow]);
    expect(proposed?.scope).toEqual({
      listing,
      star_range: { from: 4, to: 5 },
      review_kinds: ['praise', 'question'],
    });
    const wide = { ...narrow, scope: { ...narrow.scope, star_range: { from: 4, to: 5 } } };
    expect(await approve(listed, [wide])).toHaveLength(1);
  });

  it('proposes one for first emails after two sequences of one kind, with the audience as it stands', async () => {
    const audience = { id: id(), traits: ['Sells vans'], roles: ['Owner'], disqualifiers: [] };
    types.answers({
      'outreach.sequence_get': {
        campaign: { id: campaign_id, name: 'Vans' },
        lead_kind: 'buyer',
        people: { all: 20 },
      },
      'campaign.get': { id: campaign_id, audience },
    });
    const mail = { account_id: null, mailbox_id: id(), standing_kind: 'email_first', author_kind: null };
    const sequences = like({ ...mail, text_kind: null }, 2).map((one) => ({
      ...one,
      record: { kind: 'sequence', id: id() },
    }));
    expect(await approve(sequences.slice(1))).toHaveLength(0);
    const [proposed] = await approve(sequences);
    expect(proposed).toMatchObject({
      mailbox_id: mail.mailbox_id,
      // Its caps count new people: 40 in four weeks.
      caps: { per_day: 2, per_week: 10 },
      scope: {
        campaign_id,
        lead_kind: 'buyer',
        audience_rule: {
          audience_id: audience.id,
          traits: ['Sells vans'],
          roles: ['Owner'],
          disqualifiers: [],
        },
      },
    });
  });

  it('names what the replies said, and none of a complaint', async () => {
    const threads = new Map<string, object>();
    const answer = (reply_detail: string, more: object = {}) => {
      const thread = id();
      const reply_kind = reply_detail === 'asks_question' ? 'interested' : 'not_now';
      const at = '2026-01-02T00:00:00.000Z';
      threads.set(thread, {
        messages: [
          { direction: 'inbound', happened_at: at, reply_kind, reply_detail, ...more },
          { direction: 'outbound', happened_at: '2026-01-03T00:00:00.000Z' },
          { direction: 'inbound', happened_at: '2026-01-05T00:00:00.000Z', reply_kind: 'unsubscribe' },
        ],
      });
      return {
        ...approval,
        id: id(),
        account_id: null,
        mailbox_id: place.venue_id,
        standing_kind: 'email_answer',
        text_kind: null,
        record: { kind: 'mail_thread', id: thread },
        asked: { kind: 'platform_agent', at: '2026-01-02T01:00:00.000Z' },
      };
    };
    types.answers({
      'thread.get': ({ input }: { input: unknown }) =>
        ok(threads.get((input as { thread_id: string }).thread_id)),
    });
    const said = ['later', 'later', 'declines', 'asks_question'].map((detail) => answer(detail));
    const complaint = answer('declines', { is_complaint: true });
    expect(await approve([complaint, ...said])).toHaveLength(0);
    const [proposed] = await approve([complaint, ...said, answer('later')]);
    expect(proposed?.scope).toEqual({ campaign_id, reply_details: ['asks_question', 'declines', 'later'] });
  });

  it('names the fields and the language of a listing, and the kind of directory with its one text', async () => {
    const [source_id, reading, text] = [id(), id(), id()];
    const changes = like({ standing_kind: 'listing_change', text_kind: null, route: 'browser' }).map(
      (one, n) => ({
        ...one,
        record: { kind: 'store_listing', id: reading },
        payload: { fields: n === 0 ? { subtitle: 'Fast' } : { description: 'It swaps.' } },
      }),
    );
    types.answers({
      'source.list': { items: [{ id: source_id, kind: 'store_listing', store: 'google_play' }] },
      'store.listing_history': { items: [{ id: reading, source_id, locale: 'en-US' }] },
      'browser.session_open': { id: id() },
    });
    types.answers({
      'approval.list': { items: changes.map(({ payload: _payload, ...one }) => one) },
      'standing.list': { items: [] },
    });
    const payloads = new Map(changes.map((one) => [one.id, one]));
    types.answers({
      'approval.get': ({ input }: { input: unknown }) =>
        ok(payloads.get((input as { approval_id: string }).approval_id)),
      'standing.preview': { same_scope: null, cap_ceiling: { per_day: 1, per_week: 1 }, budget_cents: 5 },
    });
    await types.on('approval.approved', { kind: 'approval', id: changes[0]?.id ?? '' });
    expect(types.inputs('standing.propose')).toMatchObject([
      {
        kind: 'listing_change',
        caps: { per_day: 1, per_week: 1 },
        scope: {
          listing: { store: 'google_play', product_source_id: source_id },
          locale: 'en-US',
          fields: ['description', 'subtitle'],
        },
      },
    ]);
    // Each directory is a place of its own, and the scope names their kind.
    types.answers({ 'venue.get': { id: id(), directory_kind: 'startup' } });
    const forms = like({ standing_kind: 'directory_form', text_kind: null, draft_version_id: text }).map(
      (one) => ({
        ...one,
        venue_id: id(),
      }),
    );
    const [, proposed] = await approve(forms);
    expect(proposed).toMatchObject({ scope: { directory_kind: 'startup', listing_text: text } });
    expect(proposed).not.toHaveProperty('venue_id');
  });

  it('lays the coming items inside the caps', async () => {
    const day = types.world.clock.now().toISOString().slice(0, 10);
    const tasks = [1, 2, 3].map(() => ({
      id: id(),
      kind: 'communities.community_reply',
      campaign_id,
      venue_id: place.venue_id,
      account_id: place.account_id,
      route: 'api',
      due_date: day,
    }));
    // Work of the same place that the scope does not cover keeps its day.
    const other = { ...tasks[0], id: id(), kind: 'communities.community_post' };
    types.answers({
      'standing.get': {
        ...place,
        kind: 'reply_api',
        scope,
        caps: { per_day: 1, per_week: 2 },
        ends_at: new Date(types.world.clock.now().getTime() + 28 * 86_400_000).toISOString(),
      },
      'task.list': { items: [other, ...tasks] },
    });
    await types.on('standing.given', { kind: 'standing_approval', id: id() });
    const after = (days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
    expect(types.inputs('task.update').map(({ due_date }) => due_date)).toEqual([after(1), after(7)]);
    byRule();
  });

  it('keeps the reason of a no, asks again only for items cancelled by that pause, records refusals, and ends one with its campaign', async () => {
    const standing_approval_id = id();
    const [version, thread_id, sequence_id, old_version, manual_version] = [id(), id(), id(), id(), id()];
    types.answers({
      'standing.get': { kind: 'reply_api', decline_reason: 'I want to read them' },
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
    const nowIso = types.world.clock.now().toISOString();
    const oldIso = new Date(Date.parse(nowIso) - 3_600_000).toISOString();
    types.answers({
      'standing.release_list': {
        items: [
          {
            id: id(),
            draft_version_id: version,
            route: 'api',
            record: null,
            cancelled: { at: nowIso, reason: 'Its standing approval was paused: A complaint came.' },
          },
          {
            id: id(),
            draft_version_id: version,
            route: 'api',
            record: { kind: 'mail_thread', id: thread_id },
            cancelled: { at: nowIso, reason: 'Its standing approval was paused: A complaint came.' },
          },
          {
            id: id(),
            draft_version_id: null,
            route: 'api',
            record: { kind: 'sequence', id: sequence_id },
            cancelled: { at: nowIso, reason: 'Its standing approval was paused: A complaint came.' },
          },
          {
            id: id(),
            draft_version_id: old_version,
            route: 'api',
            record: null,
            cancelled: { at: oldIso, reason: 'Its standing approval was paused: An earlier pause.' },
          },
          {
            id: id(),
            draft_version_id: manual_version,
            route: 'api',
            record: null,
            cancelled: { at: nowIso, reason: 'Cancelled by hand' },
          },
        ],
      },
      'approval.request': () => refused('No longer open'),
    });
    await types.on(
      'standing.paused',
      { kind: 'standing_approval', id: standing_approval_id },
      { trip: 'complaint' },
    );
    expect(types.inputs('approval.request')).toMatchObject([{ draft_version_id: version }]);
    expect(types.inputs('approval.request')).toHaveLength(1);
    expect(types.inputs('thread.reply_send')).toEqual([{ thread_id, draft_version_id: version }]);
    expect(types.inputs('outreach.sequence_start')).toEqual([{ sequence_id }]);
    expect(types.inputs('agent.note_save').some((n) => String(n.body).includes('refusal'))).toBe(true);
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
  const sorted = async (message: Record<string, unknown>, standing: unknown[] = [], thread = {}) => {
    types.answers({
      'thread.get': { lead_id, ...thread, messages: [{ reply_kind: 'interested', ...message }] },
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
    expect(types.inputs('task.create')).toMatchObject([
      { kind: 'outreach.offer', title: 'Decide on the terms' },
    ]);
  });

  it('uses outreach.outcome and outreach.challenge task kinds for sorted reply follow-up tasks', async () => {
    await sorted({ reply_detail: 'already_done' });
    await sorted({ reply_detail: 'refers_someone', named_colleague: null });
    await sorted({ reply_kind: 'out_of_office', reply_detail: 'asks_for_proof' });
    expect(types.inputs('task.create')).toMatchObject([
      { kind: 'outreach.outcome', title: 'Record the outcome' },
      { kind: 'outreach.outcome', title: 'Add the person they named' },
      { kind: 'outreach.challenge', title: 'Show that a person writes' },
    ]);
  });

  it('answers a reply of a thread that belongs to no campaign', async () => {
    await sorted({ reply_detail: 'asks_question' }, [], { campaign_id: null });
    expect(started()).toHaveLength(1);
    expect(started()[0]).not.toHaveProperty('campaign_id');
  });

  it('snoozes until the date that was named, and closes after a no', async () => {
    await sorted({ reply_kind: 'not_now', reply_detail: 'later', later_date: '2026-03-01' });
    expect(types.inputs('lead.snooze')).toEqual([{ lead_id, until: '2026-03-01' }]);
    await sorted({ reply_kind: 'not_now', reply_detail: 'declines' });
    expect(types.inputs('lead.close')).toMatchObject([{ lead_id, reason: 'declined' }]);
    expect(started()).toHaveLength(0);
  });

  it('thanks for a "later" only where a standing approval names it, and never after a complaint', async () => {
    const standing = [{ kind: 'email_answer', state: 'active', scope: { reply_details: ['later'] } }];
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
      'queue.runway_get': {
        runs_alone_until: '2026-01-09T00:00:00.000Z',
        first_stop: { name: 'The mailbox signs out' },
      },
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

  it('preserves unset caps when tightening and skips standing.tighten when both caps are null', async () => {
    const weeklyOnly = {
      id: id(),
      caps: { per_day: null, per_week: 10 },
      given_at: '2026-01-01T00:00:00.000Z',
    };
    const uncapped = {
      id: id(),
      caps: { per_day: null, per_week: null },
      given_at: '2026-01-01T00:00:00.000Z',
    };
    const directive = {
      kind: 'budget_share',
      created_at: '2026-01-02T00:00:00.000Z',
      payload: { share: 0.2, previous_share: 0.4 },
    };
    types.answers({
      'agent.list': { items: [{ kind: 'supervisor', directives: [directive] }] },
      'standing.list': { items: [weeklyOnly, uncapped] },
    });
    await daily();
    expect(types.inputs('standing.tighten')).toEqual([
      {
        standing_approval_id: weeklyOnly.id,
        caps: { per_week: 5 },
        reason: "The product's share of the budget was lowered.",
      },
    ]);
    expect(types.inputs('standing.tighten')[0]?.caps).not.toHaveProperty('per_day');
  });

  it('forms, enrolls, previews, and starts the next email_first wave when the prior wave started its last person', async () => {
    const [campaignId, audienceId, mailboxId, priorId, nextId, leadId] = [id(), id(), id(), id(), id(), id()];
    types.answers({
      'agent.list': { items: [{ kind: 'supervisor', directives: [] }] },
      'standing.list': ({ input }: { input: unknown }) =>
        (input as { states?: string[] }).states?.includes('active')
          ? ok({
              items: [
                {
                  id: id(),
                  kind: 'email_first',
                  state: 'active',
                  mailbox_id: mailboxId,
                  caps: { per_day: 2, per_week: 5 },
                  scope: {
                    campaign_id: campaignId,
                    lead_kind: 'buyer',
                    audience_rule: {
                      audience_id: audienceId,
                      traits: [],
                      roles: [],
                      disqualifiers: [],
                    },
                  },
                },
              ],
            })
          : ok({ items: [] }),
      'outreach.sequence_list': {
        items: [
          {
            id: priorId,
            lead_kind: 'buyer',
            mailbox: { id: mailboxId, address: 'hi@example.test', state: 'sending' },
            state: 'running',
            people: { all: 5, written_to: 5, by_state: {} },
            created: { at: '2026-01-01T00:00:00.000Z' },
          },
        ],
      },
      'outreach.sequence_get': {
        id: priorId,
        opt_out_line: 'Reply no to stop.',
        language: 'en',
        facts_used: [],
        claims_left_out: [],
        step_texts: [{ position: 1, subject: 'Quick note', body: 'Hello there', wait_days: 0 }],
      },
      'lead.list': {
        items: [
          {
            id: leadId,
            kind: 'buyer',
            stage: 'qualified',
            audience: { id: audienceId },
            snoozed_until: null,
          },
        ],
      },
      'outreach.sequence_create': { id: nextId },
      'outreach.sequence_enroll': { sequence_id: nextId, people_in_it: 1, added: [], left_out: [] },
      'outreach.sequence_preview': {
        sequence_id: nextId,
        may_start: true,
        fingerprint: 'abcdef1234567890',
      },
      'outreach.sequence_start': { sequence_id: nextId, state: 'running', approval_id: id() },
    });
    await daily();
    expect(types.inputs('outreach.sequence_create')).toMatchObject([
      {
        campaign_id: campaignId,
        lead_kind: 'buyer',
        mailbox_id: mailboxId,
        opt_out_line: 'Reply no to stop.',
      },
    ]);
    expect(types.inputs('outreach.sequence_enroll')).toMatchObject([
      { sequence_id: nextId, people: [{ lead_id: leadId }] },
    ]);
    expect(types.inputs('outreach.sequence_start')).toMatchObject([
      { sequence_id: nextId, fingerprint: 'abcdef1234567890' },
    ]);
  });

  it('proposes starter standings for listing_change, directory_form, email_first, and email_answer and retries starter examples in daily', async () => {
    const [
      runId,
      storeVenueId,
      dirVenueId,
      mailVenueId,
      storeAccountId,
      dirAccountId,
      mailboxId,
      sourceId,
      campaignId,
      audienceId,
      approvedVersionId,
      starterId,
    ] = [id(), id(), id(), id(), id(), id(), id(), id(), id(), id(), id(), id()];
    types.answers({
      'run.get': { id: runId, agent_type: 'planner', state: 'done', result: { items: [] } },
      'product.get': { id: types.world.productId, state: 'plan_proposed' },
      'plan.get': {
        plan: { version: 1 },
        items: [
          {
            state: 'proposed',
            route: 'api',
            venue: { id: storeVenueId, network: 'app_store', name: 'App Store' },
            runs: { standing_kind: 'listing_change' },
          },
          {
            state: 'proposed',
            route: 'browser',
            venue: { id: dirVenueId, network: 'dir', name: 'Startup Dir' },
            runs: { standing_kind: 'directory_form' },
          },
          {
            state: 'proposed',
            route: 'api',
            campaign: { id: campaignId, name: 'Outreach', state: 'active' },
            venue: { id: mailVenueId, network: 'email', name: 'Email' },
            title: 'Buyer outreach',
            runs: { standing_kind: 'email_first' },
          },
          {
            state: 'proposed',
            route: 'api',
            campaign: { id: campaignId, name: 'Outreach', state: 'active' },
            venue: { id: mailVenueId, network: 'email', name: 'Email' },
            runs: { standing_kind: 'email_answer' },
          },
        ],
      },
      'standing.list': { items: [] },
      'account.list': {
        items: [
          { id: storeAccountId, venue_id: storeVenueId, standing: 'good' },
          { id: dirAccountId, venue_id: dirVenueId, standing: 'good' },
        ],
      },
      'outreach.mailbox_list': { items: [{ id: mailboxId, state: 'sending' }] },
      'source.list': { items: [{ id: sourceId, kind: 'store_listing', store: 'app_store' }] },
      'store.listing_history': { items: [{ id: id(), locale: 'en-US' }] },
      'venue.get': ({ input }: { input: unknown }) =>
        (input as { venue_id: string }).venue_id === dirVenueId
          ? ok({ id: dirVenueId, directory_kind: 'startup_directory' })
          : ok({ id: storeVenueId, directory_kind: null }),
      'approval.list': {
        items: [
          {
            id: id(),
            state: 'approved',
            standing_kind: 'directory_form',
            draft_version_id: approvedVersionId,
          },
        ],
      },
      'campaign.list': { items: [] },
      'campaign.get': {
        id: campaignId,
        audience: { id: audienceId, traits: ['Offline'], roles: ['Owner'], disqualifiers: [] },
      },
      'audience.list': { items: [] },
      'standing.preview': { same_scope: null, cap_ceiling: null, budget_cents: 0 },
      'standing.propose': {
        standing_approval: { id: starterId },
        is_new: true,
        examples_missing: 3,
        examples_started: 0,
      },
    });
    await types.on('run.done', { kind: 'run', id: runId });
    expect(types.inputs('standing.propose').map((one) => one.kind)).toEqual([
      'listing_change',
      'directory_form',
      'email_first',
      'email_answer',
    ]);

    types.world.calls.length = 0;
    types.answers({
      'agent.list': { items: [{ kind: 'supervisor', directives: [] }] },
      'standing.list': ({ input }: { input: unknown }) =>
        (input as { states?: string[] }).states?.includes('proposed')
          ? ok({
              items: [
                {
                  id: starterId,
                  state: 'proposed',
                  kind: 'email_answer',
                  venue_id: mailVenueId,
                  account_id: null,
                  mailbox_id: mailboxId,
                  route: 'api',
                  scope: { campaign_id: campaignId, reply_details: ['later'] },
                  caps: { per_day: 1, per_week: 3 },
                  budget_cents: 0,
                  ends_at: '2026-02-01T00:00:00.000Z',
                  proposed: { reason: 'Starter standing approval proposed alongside the first plan.' },
                },
              ],
            })
          : ok({ items: [] }),
      'standing.preview': {
        examples_missing: 3,
        next: { items: [{ task_id: id(), title: 'Answer reply' }] },
      },
    });
    await daily();
    expect(types.inputs('standing.propose')).toMatchObject([{ kind: 'email_answer', mailbox_id: mailboxId }]);
  });
});

describe('an accepted revision', () => {
  it('goes to the model, which knows that its tasks come before the save that applies it', async () => {
    const revision_id = id();
    const [task_id, campaign_id] = [id(), id()];
    types.answers({
      'revision.get': { id: revision_id, campaign: { id: campaign_id } },
      'task.cancel': { id: task_id },
      'campaign.save': { id: campaign_id },
    });
    await types.on(
      'revision.accepted',
      { kind: 'revision', id: revision_id },
      {},
      { toolCalls: [{ name: 'task__cancel', input: { task_id, reason: 'The revision drops it' } }] },
      { toolCalls: [{ name: 'campaign__save', input: { campaign_id, revision_id } }] },
      { text: 'It is applied' },
    );
    const shown = types.shown('supervisor.step');
    expect(shown).toContain('is the only way in which you may change a campaign that was confirmed');
    expect(shown).toContain('campaign.save');
    expect(types.inputs('campaign.save')).toEqual([{ campaign_id, revision_id }]);
  });
});
