import { agentRowSchema, agentWorkSchema } from '@superseo/api-contract/ops/main/agent';
import { budgetSchema } from '@superseo/api-contract/ops/main/budget';
import { placementSchema } from '@superseo/api-contract/ops/main/placement';
import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import {
  groups,
  handoff,
  lost,
  mrfix,
  noGroups,
  pad,
  paused,
  pausedOne,
  products,
  queueOf,
  runwayWith,
  session,
  standingOne,
  standingsOf,
  wave,
} from '../PhoneToday/sample.ts';

type Agents = DataOf<'main', 'agent.list'>;
type Agent = Agents['items'][number];

const agent = (words: string, name: string, change: Partial<Agent>): Agent =>
  record(agentRowSchema, { id: fixedId('agent', words), name, state: 'idle', ...change });
const run = (words: string, change: Partial<Agent['runs'][number]>) =>
  record(agentWorkSchema, { id: fixedId('run', words), started_at: '2027-01-12T08:51:00.000Z', ...change });

const working = agent('mrfix', 'MrFix supervisor', {
  state: 'working',
  since: '2027-01-12T08:51:00.000Z',
  runs: [run('one', { agent_name: 'MrFix supervisor', what: 'Plans the week' })],
  subagents: [
    run('two', {
      agent_name: 'Researcher',
      what: 'Reads r/webdev',
    }),
  ],
});
const waiting = agent('pad', 'Pad supervisor', {
  waits_for_person: [
    {
      run_id: fixedId('run', 'console'),
      for: 'handoff',
      record: { kind: 'handoff', id: handoff },
      since: '2027-01-12T08:40:00.000Z',
    },
    {
      run_id: fixedId('run', 'wave'),
      for: 'approval',
      record: { kind: 'approval', id: wave },
      since: '2027-01-12T07:00:00.000Z',
    },
  ],
});
const lastRun = (finished_at: string): Agent['last_run'] => ({
  ...record(agentRowSchema.shape.last_run.unwrap(), {}),
  id: fixedId('run', 'failed'),
  agent_name: 'Analyst',
  what: 'Read the numbers of yesterday',
  state: 'failed',
  finished_at,
});
const failed = agent('orchestrator', 'Orchestrator', { last_run: lastRun('2027-01-12T05:00:00.000Z') });
const agentsOf = (items: Agent[]): Agents => ({
  ...sample('agent.list', {}),
  items,
  day_started_at: '2027-01-12T00:00:00.000Z',
});

const placement = (words: string, change: Partial<DataOf<'main', 'placement.list'>['items'][number]>) =>
  record(placementSchema, {
    id: fixedId('placement', words),
    product: { id: mrfix, name: 'MrFix' },
    title: words,
    route: 'api',
    ...change,
  });
const placementsOf = (items: ReturnType<typeof placement>[], next_cursor: string | null = null) =>
  ok({ items, next_cursor, summary: null });
const note = placement('The weekly note', {
  state: 'live',
  live_verified_at: '2027-01-11T14:05:00.000Z',
  released: {
    how: 'standing',
    approval_id: null,
    standing_approval: { id: standingOne.id, kind: 'post_api' },
  },
  clicks: { value: 12, counted_by: 'platform', why_none: null },
});
const byHand = placement('A guide by hand', {
  route: 'by_hand',
  state: 'recorded',
  live_verified_at: null,
  released: { how: 'by_hand', approval_id: null, standing_approval: null },
  clicks: { value: null, counted_by: null, why_none: 'not_connected' },
});
const quiet = placement('Posted a minute ago', {
  state: 'recorded',
  live_verified_at: null,
  released: { how: 'item', approval_id: wave, standing_approval: null },
  clicks: { value: 0, counted_by: 'platform', why_none: null },
});

const budget = record(budgetSchema, {
  subject: 'organization',
  period: 'day',
  amount_micros: 6_000_000,
  spent_micros: 1_840_000,
  state: 'open',
});
const budgetOf = (change: Partial<DataOf<'main', 'budget.get'>> = {}) =>
  ok({
    ...sample('budget.get', {}),
    budgets: [budget],
    spent: { day_micros: 1_840_000, month_micros: 20_000_000 },
    by_product: [
      { product: { id: mrfix, name: 'MrFix' }, day_micros: 1_200_000, month_micros: 0 },
      { product: { id: pad, name: 'Pad' }, day_micros: 640_000, month_micros: 0 },
    ],
    ...change,
  });

const answers: Answers<'main'> = {
  'org.get': ok(
    sample('org.get', {
      pauses: {
        agents: { is_on: false, changed_by: null, changed_at: null },
        outbound: { is_on: false, changed_by: null, changed_at: null },
      },
    }),
  ),
  'product.list': ok(products),
  'agent.list': ok(agentsOf([working, waiting, failed])),
  'queue.runway_get': ok(runwayWith([lost])),
  'standing.list': ok(standingsOf([standingOne, pausedOne])),
  'placement.list': placementsOf([note, byHand, quiet]),
  'queue.get': ok(queueOf(groups)),
  'budget.get': budgetOf(),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'PhoneStatus'>>>;
const draw = (change: Answers<'main'> = {}, person: 'viewer' | 'member' | 'admin' = 'admin') =>
  renderScreen('PhoneStatus', {
    params: {},
    answers: { ...answers, ...change },
    person,
    onPhone: true,
  });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const said = (anchor: string) => page.getByTestId(anchor).textContent ?? '';
const hrefOf = (anchor: string) => {
  const found = page.getByTestId(anchor);
  return (
    (found.matches('a') ? found : (found.querySelector('a') ?? found.closest('a')))?.getAttribute('href') ??
    ''
  );
};
const all = () => document.body.textContent ?? '';

conformsToList('PhoneStatus', { params: {}, answers });

describe('the headline', () => {
  it('counts the agents at work, what is held, what stopped and what failed', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One agent is working.');
    expect(all()).toContain('2 items are held for you. 3 things have stopped. One run failed today.');
  });

  it('says that nothing stopped or failed only once everything was read', async () => {
    const calm: Answers<'main'> = {
      'agent.list': ok(agentsOf([working])),
      'standing.list': ok(standingsOf([standingOne])),
      'queue.runway_get': ok(runwayWith([])),
      'queue.get': ok(queueOf(noGroups)),
    };
    const drawn = await draw({ ...calm, 'queue.runway_get': stuck });
    expect(all()).not.toContain('Nothing stopped or failed today.');
    drawn.unmount();
    await draw(calm);
    expect(all()).toContain('Nothing stopped or failed today.');
    expect(page.queryByTestId('stops')).toBeNull();
  });
});

describe('stops', () => {
  it('come first, each once, with what to do about it', async () => {
    await draw();
    expect(said(`paused-${paused}`)).toContain('Two posts were removed there.');
    expect(said(`paused-${paused}`)).toContain('3 items had gone out under it.');
    expect(hrefOf(`paused-${paused}`)).toContain(paused);
    expect(said(`handoff-${handoff}`)).toContain('The code came by SMS to your phone.');
    expect(hrefOf(`handoff-${handoff}`)).toBe(`/sessions/${session}`);
    expect(said('stream-search')).toContain('A connection it needs is lost.');
    expect(said(`failed-${failed.id}`)).toContain('Read the numbers of yesterday');
    const cards = page.getByTestId('stops').compareDocumentPosition(page.getByTestId('agents'));
    expect(cards & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('leaves out a run that failed before today', async () => {
    await draw({
      'agent.list': ok(agentsOf([{ ...failed, last_run: lastRun('2027-01-11T05:00:00.000Z') }])),
    });
    expect(page.queryByTestId(`failed-${failed.id}`)).toBeNull();
  });

  it('shows localized trip wording instead of raw enum names', async () => {
    const tripped = {
      ...pausedOne,
      paused: {
        at: '2027-01-12T06:00:00.000Z',
        by: null,
        reason: null,
        trip: 'account_warning' as const,
        says: null,
        record: null,
        resume_refused_while: null,
        rule_read_at: null,
      },
    };
    await draw({ 'standing.list': ok(standingsOf([standingOne, tripped])) });
    expect(said(`paused-${paused}`)).toContain('It stopped at: An account warning');
    expect(said(`paused-${paused}`)).not.toContain('account_warning');
  });

  it('routes stopped streams directly to standing approval or approval detail when known', async () => {
    const pausedStandingId = fixedId('standing', 'stream_standing');
    const approvalId = fixedId('approval', 'stream_approval');
    await draw({
      'queue.runway_get': ok(
        runwayWith([
          {
            key: 'bluesky',
            name: 'Bluesky posts',
            why: 'standing_approval_paused',
            waits_for: 'a Member',
            held: [
              {
                why: 'standing_approval_paused',
                waits_for: 'a Member',
                move: {
                  words: 'Resume it.',
                  operation: 'standing.resume',
                  record: { kind: 'standing_approval', id: pausedStandingId },
                },
              },
            ],
          },
          {
            key: 'outreach',
            name: 'Outreach wave',
            why: 'outbound_paused',
            waits_for: 'an Admin',
            held: [
              {
                why: 'outbound_paused',
                waits_for: 'an Admin',
                move: {
                  words: 'Open the request.',
                  operation: 'approval.give',
                  record: { kind: 'approval', id: approvalId },
                },
              },
            ],
          },
        ]),
      ),
    });
    expect(hrefOf('stream-bluesky')).toBe(`/standing/${pausedStandingId}`);
    expect(hrefOf('stream-outreach')).toBe(`/approvals/${approvalId}`);
  });

  it('reads every page of standing approvals before counting stops', async () => {
    const pausedTwo = {
      ...pausedOne,
      id: fixedId('standing', 'paused2'),
      sentence: 'Second page paused',
    };
    await draw({
      'standing.list': ({ cursor }) =>
        cursor === undefined
          ? ok({ ...standingsOf([standingOne], { paused: 1 }), next_cursor: 'p2' })
          : ok({ ...standingsOf([pausedTwo], { paused: 1 }), next_cursor: null }),
    });
    expect(said(`paused-${pausedTwo.id}`)).toContain('Second page paused');
  });
});

describe('the agents', () => {
  it('says what each does, with its subagents and for how long', async () => {
    await draw();
    const row = said(`agent-${working.id}`);
    expect(row).toContain('Plans the week');
    expect(row).toContain('Researcher: Reads r/webdev');
    expect(row).toContain('9');
    expect(page.queryByTestId(`agent-${failed.id}`)).toBeNull();
  });

  it('leads from a run that waits to the item that it waits for', async () => {
    await draw();
    expect(hrefOf(`waits-${fixedId('run', 'console')}`)).toBe(`/sessions/${session}`);
    expect(said(`waits-${fixedId('run', 'console')}`)).toContain('Hand-off');
    expect(hrefOf(`waits-${fixedId('run', 'wave')}`)).toBe(`/approvals/${wave}`);
  });

  it('names what a waiting request is about, and why it waits', async () => {
    await draw();
    const row = said(`waits-${fixedId('run', 'wave')}`);
    expect(row).toContain('Second wave of emails');
    expect(row).toContain('Waits for a yes');
  });

  it('says when the next run is due while nothing runs', async () => {
    await draw({
      'agent.list': ok(agentsOf([agent('pad', 'Pad', { next_turn_at: '2027-01-12T14:00:00.000Z' })])),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No agent is working.');
    expect(said('nothing-runs')).toContain('The next run is due');
  });

  it('says that there is none yet', async () => {
    await draw({ 'agent.list': ok(agentsOf([])) });
    expect(said('nothing-runs')).toContain('No agent is here yet.');
  });
});

describe('the figures', () => {
  it('has the horizon with the counts of the standing approvals', async () => {
    await draw();
    expect(said('alone')).toContain('Mon 8 Feb');
    expect(said('alone')).toContain('MrFix email outreach');
    expect(said('standing')).toContain('1 active · 1 paused · 1 proposed');
    expect(hrefOf('open-standing')).toBe('/standing');
  });

  it('says that what runs has no end that is known', async () => {
    await draw({
      'queue.runway_get': ok(
        runwayWith([{ stopped: false, until: null }], {
          runs_alone_until: null,
          first_stop_at: null,
          first_stop: null,
        }),
      ),
    });
    expect(said('runs-alone')).toContain('nothing that runs has an end');
  });

  it('says that nothing goes out by itself', async () => {
    await draw({
      'queue.runway_get': ok(
        runwayWith([], { runs_alone_until: null, first_stop_at: null, first_stop: null }),
      ),
    });
    expect(said('runs-alone')).toContain('Nothing goes out by itself now.');
  });

  it('has the cost of today against the budget, for each product', async () => {
    await draw();
    expect(said('spent')).toContain('$1.84');
    expect(said('spent')).toContain('of $6.00');
    expect(said('spent')).toContain('Pad$0.64');
  });

  it('says what the plan allows, or that no budget is set', async () => {
    const drawn = await draw({ 'budget.get': budgetOf({ budgets: [], plan_day_limit_micros: 8_000_000 }) });
    expect(said('spent')).toContain('the most of the plan');
    drawn.unmount();
    await draw({ 'budget.get': budgetOf({ budgets: [], plan_day_limit_micros: null }) });
    expect(said('spent')).toContain('No budget is set for the day');
  });

  it('marks a budget that is spent', async () => {
    await draw({ 'budget.get': budgetOf({ budgets: [{ ...budget, state: 'spent' }] }) });
    expect(said('spent')).toContain('All of it is spent');
  });

  it('counts the queue by group, with the minutes, and leads to each', async () => {
    await draw();
    expect(said('yours')).toContain('6');
    expect(said('yours')).toContain('about 16 min');
    expect(hrefOf('yours-by_hand')).toBe('/today?group=by_hand');
    expect(hrefOf('open-today')).toBe('/today');
  });

  it('says that nothing would move faster', async () => {
    await draw({ 'queue.get': ok(queueOf(noGroups)) });
    expect(said('yours')).toContain('Nothing would move faster with you now.');
  });
});

describe('what went out', () => {
  it('says how each left, whether it was seen live, and its clicks', async () => {
    await draw();
    expect(said(`placement-${note.id}`)).toContain('By itself');
    expect(said(`placement-${note.id}`)).toContain('Seen live');
    expect(said(`placement-${note.id}`)).toContain('12 clicks');
    expect(said(`placement-${byHand.id}`)).toContain('By hand');
    expect(said(`placement-${byHand.id}`)).toContain('Clicks need analytics');
    expect(said(`placement-${quiet.id}`)).toContain('Not seen live yet');
    expect(said(`placement-${quiet.id}`)).toContain('No clicks yet');
    expect(hrefOf(`placement-${note.id}`)).toContain(note.id);
  });

  it('shows more of the list, and says when it is empty', async () => {
    const drawn = await draw({
      'placement.list': ({ cursor }) =>
        cursor === undefined ? placementsOf([note], 'next') : placementsOf([byHand]),
    });
    expect(page.queryByTestId(`placement-${byHand.id}`)).toBeNull();
    await drawn.user.click(within(page.getByTestId('went-out')).getByRole('button'));
    await drawn.settle();
    expect(page.getByTestId(`placement-${byHand.id}`)).not.toBeNull();
    drawn.unmount();
    await draw({ 'placement.list': placementsOf([]) });
    expect(said('went-out')).toContain('Nothing has gone out yet.');
  });
});

describe('the pause', () => {
  const org = sample('org.agents_pause', { runs_stopped: 2 });

  it('asks first, and sends nothing with a yes before it', async () => {
    const drawn = await draw({ 'org.agents_pause': needsConfirm('Two runs stop.') });
    await press(drawn, 'pause');
    expect(drawn.api.callsOf('org.agents_pause').map(({ confirm }) => confirm)).toEqual([false]);
    expect(said('confirm')).toContain('Two runs stop.');
    drawn.api.answer({
      'org.agents_pause': ok(org),
      'org.get': ok(
        sample('org.get', {
          pauses: {
            agents: { is_on: true, changed_by: null, changed_at: null },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
        }),
      ),
      'agent.list': ok(agentsOf([{ ...working, state: 'paused', paused_by: 'organization' }])),
    });
    await press(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('org.agents_pause').at(-1)).toMatchObject({ input: {}, confirm: true });
    expect(all()).toContain('All agents are paused. 2 runs stopped.');
    expect(page.getByTestId('resume')).not.toBeNull();
    expect(page.queryByTestId('pause')).toBeNull();
  });

  it('goes by the answer where no agent is there to say it', async () => {
    const drawn = await draw({
      'org.get': ok(
        sample('org.get', {
          pauses: {
            agents: { is_on: false, changed_by: null, changed_at: null },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
        }),
      ),
      'agent.list': ok(agentsOf([])),
      'org.agents_pause': needsConfirm('None stops.'),
    });
    await press(drawn, 'pause');
    drawn.api.answer({
      'org.agents_pause': ok({ ...org, runs_stopped: 0, agents: { ...org.agents, is_on: true } }),
      'org.get': ok(
        sample('org.get', {
          pauses: {
            agents: { is_on: true, changed_by: null, changed_at: null },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
        }),
      ),
    });
    await press(drawn, 'confirm-yes');
    expect(all()).toContain('All agents are paused.');
    expect(page.getByTestId('resume')).not.toBeNull();
  });

  it('lets them go on', async () => {
    const drawn = await draw({
      'org.get': ok(
        sample('org.get', {
          pauses: {
            agents: { is_on: true, changed_by: null, changed_at: null },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
        }),
      ),
      'agent.list': ok(agentsOf([{ ...working, state: 'paused', paused_by: 'organization' }])),
      'org.agents_resume': needsConfirm('Two runs go on.'),
    });
    await press(drawn, 'resume');
    drawn.api.answer({
      'org.agents_resume': ok(sample('org.agents_resume', { runs_resumed: 2 })),
      'org.get': ok(
        sample('org.get', {
          pauses: {
            agents: { is_on: false, changed_by: null, changed_at: null },
            outbound: { is_on: false, changed_by: null, changed_at: null },
          },
        }),
      ),
      'agent.list': ok(agentsOf([working])),
    });
    await press(drawn, 'confirm-yes');
    expect(all()).toContain('The agents go on. 2 runs go on.');
    expect(page.getByTestId('pause')).not.toBeNull();
  });

  it('says why it was refused, and that no answer came', async () => {
    const drawn = await draw({ 'org.agents_pause': refused('state', 'The agents are paused already.') });
    await press(drawn, 'pause');
    expect(all()).toContain('The agents are paused already.');
    drawn.api.answer({ 'org.agents_pause': broken });
    await press(drawn, 'pause');
    expect(all()).not.toContain('All agents are paused.');
  });

  it('is off for a member, with who may', async () => {
    await draw({}, 'member');
    expect(page.getByTestId('pause').getAttribute('aria-disabled')).toBe('true');
    expect(all()).toContain('“Pause all outbound work” is in Control, on a computer.');
  });
});

describe('the states', () => {
  it('is a page with its name while nothing has come', async () => {
    await draw({ 'agent.list': stuck, 'budget.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Status');
    expect(page.queryByTestId('spent')).toBeNull();
  });

  it('shows the refusal of one part, and the others', async () => {
    await draw({ 'budget.get': refused('role', 'A viewer does not see costs.') });
    expect(all()).toContain('A viewer does not see costs.');
    expect(page.getByTestId('yours')).not.toBeNull();
  });

  it('keeps what was read when it cannot be read again', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'agent.list': away });
    await drawn.event('run.started');
    expect(page.getByTestId(`agent-${working.id}`)).not.toBeNull();
    expect(page.getAllByRole('button', { name: /Retry|Try again/ }).length).toBeGreaterThan(0);
  });

  it('can be read offline, and the pause is off', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId(`agent-${working.id}`)).not.toBeNull();
    expect(page.getByTestId('pause').getAttribute('aria-disabled')).toBe('true');
  });

  it('reads again after the events that make a part old', async () => {
    const drawn = await draw();
    for (const [event, operation] of [
      ['run.done', 'agent.list'],
      ['standing.paused', 'standing.list'],
      ['placement.live', 'placement.list'],
      ['approval.requested', 'queue.get'],
    ] as const) {
      const before = drawn.api.callsOf(operation).length;
      await drawn.event(event);
      expect(drawn.api.callsOf(operation).length, operation).toBeGreaterThan(before);
    }
  });
});
