import { standingTripRules } from '@superseo/api-contract/manifest/standing-kinds';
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
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { sample } from '../ApprovalDetail/sample.ts';
import {
  approver,
  checksOf,
  type Detail,
  dana,
  hash,
  ids,
  omar,
  paused,
  products,
  proposed,
  releasedOf,
  releases,
  requestOf,
  type Standing,
  working,
} from '../StandingApprovals/samples.ts';

const examples: Detail['examples'] = ['One', 'Two', 'Three'].map((n) => ({
  id: fixedId('example', n),
  draft_id: fixedId('draft', n),
  version: 2,
  title: `Example ${n}`,
  language: 'en',
  body: `Hello from example ${n}.`,
  fields: null,
  to: null,
  subject: null,
  answers: null,
  checks: checksOf(),
  second_reader: { said: 'agreed', reason: 'It says what the fact sheet says.', words: [] },
}));
const trips = standingTripRules.map(({ key }) => ({
  key,
  what: `What trips ${key}`,
  also_pauses: key === 'complaint' ? 'the mailbox' : null,
  resume_refused_while: key === 'rule_changed' ? 'the change is not read' : null,
}));
const like = requestOf({ id: fixedId('approval', 'like'), title: 'An email you approved' });

const whole = (one: Standing, more: Partial<Detail> = {}): Detail =>
  sample('standing.get', {
    ...one,
    examples,
    trips,
    never_covers: ['The first item in a new place', 'A launch post'],
    cap_ceiling: { per_day: 2, per_week: 9 },
    history: [{ at: one.proposed.at, what: 'proposed', by: one.proposed.by, reason: one.proposed.reason }],
    approver,
    ...more,
  });
const wave = whole(proposed);
const given = whole(working, {
  history: [
    { at: '2027-01-04T08:50:00.000Z', what: 'proposed', by: dana, reason: null },
    { at: '2027-01-04T09:00:00.000Z', what: 'given', by: dana, reason: null },
  ],
});
const stopped = whole(paused);

const day = (date: string) => `2027-01-${date}`;
const preview = ok(
  sample('standing.preview', {
    standing_approval_id: ids.nordic,
    past: {
      from: '2026-12-15',
      to: '2027-01-11',
      would_have_left: 7,
      would_have_waited: 1,
      units_left: 7,
      days: [
        { date: day('10'), left: 5, waited: 0 },
        { date: day('11'), left: 2, waited: 1 },
      ],
      items: [
        {
          approval_id: ids.note,
          title: 'To Studio Alon',
          at: '2027-01-10T09:00:00.000Z',
          units: 1,
          leaves_at: '2027-01-10T09:05:00.000Z',
          waits_because: null,
          says: null,
        },
      ],
    },
    next: {
      from: day('12'),
      to: day('26'),
      would_leave: 24,
      days: [
        { date: day('12'), leave: 12 },
        { date: day('13'), leave: 12 },
      ],
      items: [
        {
          task_id: fixedId('task', 'wave'),
          approval_id: null,
          title: 'Wave two, first emails',
          due_date: day('13'),
          leaves_on: day('13'),
        },
      ],
      later: 3,
    },
  }),
);
const events = (names: readonly string[]) =>
  ok(
    sample('event.list', {
      events: names.map((name, n) => ({
        number: n + 1,
        at: '2027-01-11T10:00:00.000Z',
        name,
        record: { kind: 'standing_approval', id: ids.nordic },
        product_id: null,
        state_before: null,
        state_after: null,
        by: {
          kind: 'person',
          membership_id: dana.id,
          identity_id: null,
          login_id: null,
          agent_type: null,
          run_id: null,
          job_kind: null,
        },
        operation: null,
        params: {},
        placeholder: null,
      })),
    }),
  );
const run = ok(
  sample('run.get', {
    id: ids.run,
    agent_name: 'Supervisor',
    state: 'done',
    what: 'Looked at what you approve as written.',
  }),
);

const answers = (one: Detail): Answers<'main'> => ({
  'standing.get': ok(one),
  'standing.preview': preview,
  'standing.release_list': releases([releasedOf({})]),
  'event.list': events(['standing.proposed']),
  'run.get': run,
  'approval.list': ok(sample('approval.list', { items: [like], next_cursor: null })),
  'product.list': products,
});
const draw = (
  one: Detail,
  more: Answers<'main'> = {},
  { person, approval }: { person?: string; approval?: string } = {},
) =>
  renderScreen('StandingApprovalDetail', {
    params: { standing: one.id, ...(approval === undefined ? {} : { approval }) },
    answers: { ...answers(one), ...more },
    ...(person === undefined ? {} : { person }),
  });
type Drawn = Awaited<ReturnType<typeof draw>>;
const part = (anchor: string) => within(page.getByTestId(anchor));
const click = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = async (drawn: Drawn, anchor: string, text: string) => {
  await drawn.user.clear(page.getByTestId(anchor));
  await drawn.user.type(page.getByTestId(anchor), text);
};
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';

conformsToList('StandingApprovalDetail', {
  params: { standing: ids.bluesky },
  answers: answers({ ...given, approved_like_it: [like] }),
});

describe('a proposal', () => {
  it('has the seven parts in the order of the chapter, and then the answer', async () => {
    await draw(whole(proposed, { approved_like_it: [like] }));
    expect(title()).toBe('First emails and follow-ups for MrFix, in Email, until Mon 8 Feb.');
    const headings = page.getAllByRole('heading', { level: 2 }).map((one) => one.textContent);
    const inOrder = [
      'The scope',
      'What it would have done, and what it will do',
      'Three real examples',
      'Caps, budget and end date',
      'What makes it stop itself',
      'Who is asking, and why',
      'The fingerprint',
      'Hand this over until Mon 8 Feb?',
    ];
    const places = inOrder.map((words) => headings.findIndex((one) => one?.includes(words) === true));
    expect(places).not.toContain(-1);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(page.queryByTestId('left-under')).toBeNull();
    expect(page.queryByTestId('work')).toBeNull();
  });

  it('says the scope in one sentence and by its fields', async () => {
    await draw(wave);
    const scope = part('scope');
    expect(scope.getByText(proposed.sentence)).not.toBeNull();
    expect(scope.getByText('architecture studios of 3 to 20 people')).not.toBeNull();
    expect(scope.getByText('no website')).not.toBeNull();
    expect(scope.getByRole('link', { name: 'dana@reach.codonic.example' }).getAttribute('href')).toContain(
      ids.mailbox,
    );
  });

  it('has the figures of the preview, and what is held back by the caps', async () => {
    await draw(wave);
    const shown = part('preview');
    expect(
      shown.getByText(
        'From Tue 15 Dec to Mon 11 Jan, 7 items would have left by itself, and 1 would have waited for you.',
      ),
    ).not.toBeNull();
    expect(shown.getByText('From Tue 12 Jan to Tue 26 Jan, 24 planned items would leave.')).not.toBeNull();
    expect(shown.getByText('3 more wait for a day after that, because of the caps.')).not.toBeNull();
    expect(part(`past-${ids.note}`).getByRole('link').getAttribute('href')).toBe(`/approvals/${ids.note}`);
  });

  it('shows each example whole, with its checks, its second reader and its draft', async () => {
    const [first, ...others] = examples;
    if (first === undefined) throw new Error('There is no example');
    await draw(
      whole(proposed, {
        examples: [
          {
            ...first,
            checks: checksOf('fail'),
            second_reader: { said: 'disagreed', reason: 'A number is not in the fact sheet.', words: [] },
          },
          ...others,
        ],
      }),
    );
    const one = part('example-1');
    expect(one.getByText('Hello from example One.')).not.toBeNull();
    expect(one.getByText('7 of 8 checks')).not.toBeNull();
    expect(one.getByText('Second reader disagreed')).not.toBeNull();
    expect(one.getByText('A number is not in the fact sheet.')).not.toBeNull();
    expect(one.getByRole('link').getAttribute('href')).toBe(`/drafts/${first.draft_id}?version=2`);
    expect(part('example-2').getByText('8 of 8 checks')).not.toBeNull();
    expect(page.queryByTestId('examples-missing')).toBeNull();
  });

  it('takes up the drafts that were made since, by the very same scope', async () => {
    const drawn = await draw(whole(proposed, { examples: examples.slice(0, 1) }), {
      'standing.propose': ok({
        standing_approval: proposed,
        is_new: false,
        examples_missing: 0,
        examples_started: 0,
      }),
    });
    expect(page.getByText(/^2 of the three examples are still to be drafted/)).not.toBeNull();
    await click(drawn, 'take-up');
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toEqual({
      product_id: ids.mrfix,
      kind: 'email_first',
      venue_id: ids.emailPlace,
      account_id: null,
      mailbox_id: ids.mailbox,
      route: proposed.route,
      scope: proposed.scope,
      caps: proposed.caps,
      budget_cents: 1200,
      ends_at: proposed.ends_at,
      hold_minutes: 0,
      reason: proposed.proposed.reason,
    });
  });

  it('says who asks, why, the run and the requests like it', async () => {
    await draw(whole(proposed, { approved_like_it: [like] }));
    const asked = part('asked-by');
    expect(asked.getByText('MrFix supervisor')).not.toBeNull();
    expect(asked.getByText('You approved five emails of wave one as written.')).not.toBeNull();
    expect(asked.getByText('Looked at what you approve as written.')).not.toBeNull();
    expect(page.getByTestId('show-work').getAttribute('href')).toBe(`/runs/${ids.run}`);
    expect(part(`request-${like.id}`).getByRole('link').getAttribute('href')).toBe(`/approvals/${like.id}`);
    expect(part('fingerprint').getByText('5f1d 0c7a 9b3e')).not.toBeNull();
  });

  it('lists all eight trips even when the server omits inapplicable ones, and lists what never stands', async () => {
    await draw(
      whole(proposed, {
        trips: trips.filter(({ key }) => key !== 'removed' && key !== 'account_warning'),
      }),
    );
    for (const { key } of standingTripRules) expect(page.getByTestId(`trip-${key}`)).not.toBeNull();
    expect(part('trip-removed').getByText('Cannot trip for this kind of standing approval.')).not.toBeNull();
    expect(
      part('trip-account_warning').getByText('Cannot trip for this kind of standing approval.'),
    ).not.toBeNull();
    expect(part('trip-rule_changed').getByText('Not resumed while: the change is not read.')).not.toBeNull();
    const never = part('never');
    expect(never.getByText('A billing change')).not.toBeNull();
    expect(never.getByText('Deleting data')).not.toBeNull();
    expect(never.getByText('A launch post')).not.toBeNull();
    expect(never.getByText(/mailbox ramp and its self-pauses/)).not.toBeNull();
  });

  it('warns of the account and shows place_rule where it posts through the browser', async () => {
    await draw(
      whole(
        { ...working, state: 'proposed', kind: 'browser_post', route: 'browser', given_at: null },
        {
          place_rule: {
            automation_rule: 'Automated posts are discouraged on this site.',
            automation_rule_read_on: '2027-01-05',
            account_risk: 'Medium risk of suspension',
          },
        },
      ),
    );
    const risk = part('account-risk');
    expect(risk.getByText(/can lose the post, be restricted or be banned/)).not.toBeNull();
    expect(risk.getByText('Automated posts are discouraged on this site.')).not.toBeNull();
    expect(risk.getByText('Read on Tue 5 Jan')).not.toBeNull();
    expect(risk.getByText('Account risk: Medium risk of suspension')).not.toBeNull();
    expect(risk.getByRole('link').getAttribute('href')).toBe(`/rulebook/${ids.blueskyPlace}`);
  });

  it('shows the effect on Runs alone until for a proposal', async () => {
    await draw(
      whole(proposed, {
        runs_alone: {
          if_given: {
            until: '2027-02-08T12:00:00.000Z',
            stopped: false,
            product_until: '2027-02-01T12:00:00.000Z',
          },
          if_declined: { until: null, stopped: true, product_until: '2027-01-14T12:00:00.000Z' },
        },
      }),
    );
    const box = part('runs-alone');
    expect(box.getByText(/Mon 8 Feb/)).not.toBeNull();
    expect(box.getByText(/Stopped/)).not.toBeNull();
  });
});

describe('the answer to a proposal', () => {
  it('names who gives it and for which fingerprint in the dialog, and sends nothing before the yes', async () => {
    const drawn = await draw(wave, {
      'standing.give': [
        needsConfirm(
          `Dana Reyes gives it: until 2027-02-08 the platform lets this out by itself: ${proposed.sentence} The fingerprint of this scope is 5f1d 0c7a 9b3e.`,
        ),
        ok({ ...proposed, state: 'active' }),
      ],
    });
    expect(page.getByText(/^You give it as Sample owner.*5f1d 0c7a 9b3e/)).not.toBeNull();
    await click(drawn, 'give');
    const input = { standing_approval_id: ids.nordic, fingerprint: hash };
    expect(drawn.api.callsOf('standing.give').map((call) => [call.input, call.confirm])).toEqual([
      [input, false],
    ]);
    const dialog = part('confirm');
    expect(dialog.getByText(/Dana Reyes gives it/)).not.toBeNull();
    expect(dialog.getByText(/5f1d 0c7a 9b3e/)).not.toBeNull();
    drawn.api.answer({
      'standing.get': ok(whole({ ...proposed, state: 'active', given_at: working.given_at })),
    });
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.give').at(-1)).toMatchObject({ input, confirm: true });
    expect(page.getByText(/^It is given\./)).not.toBeNull();
    expect(page.queryByTestId('give')).toBeNull();
    expect(page.getByTestId('work')).not.toBeNull();
  });

  it('shows what became of the request after giving', async () => {
    const request = {
      ...like,
      title: 'Hello Studio Alon',
      state: 'used' as const,
      standing_approval: { id: ids.nordic, kind: 'email_first' as const, sentence: proposed.sentence },
    };
    const drawn = await draw(
      whole({ ...proposed, state: 'active', given_at: working.given_at }),
      {
        'approval.list': ok(sample('approval.list', { items: [request], next_cursor: null })),
      },
      { approval: request.id },
    );
    expect(
      part('after-give-request').getByText(
        'The request you came from went out under this standing approval.',
      ),
    ).not.toBeNull();
    drawn.unmount();

    const stillPending = {
      ...like,
      title: 'Hello Studio Alon',
      state: 'pending' as const,
      waits: {
        because: 'second_reader' as const,
        says: 'The second reader asked a person to check a claim.',
        check: null,
        breakpoint: null,
        held_under: null,
      },
    };
    await draw(
      whole({ ...proposed, state: 'active', given_at: working.given_at }),
      {
        'approval.list': ok(sample('approval.list', { items: [stillPending], next_cursor: null })),
      },
      { approval: stillPending.id },
    );
    expect(
      part('after-give-request').getByText('The request you came from still waits for a yes.'),
    ).not.toBeNull();
    expect(
      part('after-give-request').getByText('The second reader asked a person to check a claim.'),
    ).not.toBeNull();
  });

  it('searches all pages of approval.list before saying the request no longer waits', async () => {
    const request = { ...like, title: 'Hello Studio Alon', state: 'pending' as const };
    await draw(
      wave,
      {
        'approval.list': ({ cursor }) =>
          cursor === undefined
            ? ok(sample('approval.list', { items: [], next_cursor: 'page-2' }))
            : ok(sample('approval.list', { items: [request], next_cursor: null })),
      },
      { approval: request.id },
    );
    expect(page.getByText('You came here from one request: Hello Studio Alon')).not.toBeNull();
    expect(page.queryByText('The request that you came from no longer waits.')).toBeNull();
  });

  it('says why it was refused, such as a scope that changed', async () => {
    const drawn = await draw(wave, {
      'standing.give': refused('state', 'Only two of its three examples are drafted.'),
    });
    await click(drawn, 'give');
    expect(page.getByText('Only two of its three examples are drafted.')).not.toBeNull();
    drawn.api.answer({ 'standing.give': broken });
    await click(drawn, 'give');
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('approves only the request it was opened from', async () => {
    const request = { ...like, title: 'Hello Studio Alon', state: 'pending' as const };
    const drawn = await draw(
      wave,
      {
        'approval.list': ok(sample('approval.list', { items: [request], next_cursor: null })),
        'approval.give': [
          needsConfirm('One email goes out.'),
          ok(sample('approval.give', { approval: { ...request, state: 'approved' } })),
        ],
      },
      { approval: request.id },
    );
    expect(page.getByText('You came here from one request: Hello Studio Alon')).not.toBeNull();
    await click(drawn, 'approve-only');
    expect(drawn.api.callsOf('approval.give').map(({ confirm }) => confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('approval.give').at(-1)).toMatchObject({
      input: { approval_id: request.id, fingerprint: request.payload_hash },
      confirm: true,
    });
    expect(page.getByText(/This standing approval stays proposed\.$/)).not.toBeNull();
  });

  it('says that the request it was opened from no longer waits', async () => {
    await draw(wave, {}, { approval: fixedId('approval', 'gone') });
    expect(page.getByText('The request that you came from no longer waits.')).not.toBeNull();
  });

  it('declines with a reason, which it needs', async () => {
    const drawn = await draw(wave, { 'standing.decline': ok({ ...proposed, state: 'declined' }) });
    expect(isOff('decline')).toBe(true);
    await type(drawn, 'decline-reason', 'I want to read wave two myself');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await click(drawn, 'decline');
    expect(drawn.api.callsOf('standing.decline')[0]?.input).toEqual({
      standing_approval_id: ids.nordic,
      reason: 'I want to read wave two myself',
    });
  });

  it('is off, with the rule in words, for whom the rule leaves out', async () => {
    const why = 'Only an owner or an admin may answer.';
    await draw({ ...wave, may_approve: { allowed: false, why } }, {}, { person: 'member' });
    expect(isOff('give')).toBe(true);
    expect(isOff('decline')).toBe(true);
    expect(page.getAllByText(why).length).toBeGreaterThan(0);
  });

  it('keeps the preview from a viewer, and says what it needs', async () => {
    const drawn = await draw(wave, {}, { person: 'viewer' });
    expect(page.getByTestId('preview-needs')).not.toBeNull();
    expect(drawn.api.callsOf('standing.preview')).toHaveLength(0);
    expect(isOff('give')).toBe(true);
  });
});

describe('one that was given', () => {
  const input = { standing_approval_id: ids.bluesky };

  it('shows what is used of its caps and what left under it', async () => {
    await draw(given);
    expect(title()).toBe('Posts through the API for hopsesh, in Bluesky, until Mon 1 Feb.');
    const caps = part('caps');
    expect(caps.getByText('0 of 1 today')).not.toBeNull();
    expect(caps.getByText('1 of 4 this week')).not.toBeNull();
    expect(caps.getByText('$0.52 of $3.00 spent')).not.toBeNull();
    const left = part(`release-${ids.note}`);
    expect(left.getByText('8 of 8 checks')).not.toBeNull();
    expect(left.getByText(/^Left Fri 8 Jan.*Seen live.*Fingerprint aa11 bb22 cc33$/)).not.toBeNull();
    expect(left.getByRole('link', { name: 'Open the post' }).getAttribute('href')).toContain(ids.notePlaced);
    expect(page.queryByTestId('give-or-not')).toBeNull();
  });

  it('lists what left, what leaves later, what did not leave and what was held, each with why', async () => {
    const drawn = await draw(given);
    const show = (state: string, item: Parameters<typeof releasedOf>[0]) => {
      drawn.api.answer({ 'standing.release_list': releases([releasedOf(item)]) });
      return click(drawn, `left-${state}`);
    };
    const none = { left_at: null, placement: null };
    await show('leaves_later', {
      ...none,
      release_state: 'leaves_later',
      leaves_at: '2027-01-13T09:00:00.000Z',
    });
    expect(part(`release-${ids.note}`).getAllByText(/^Leaves Wed 13 Jan/).length).toBeGreaterThan(0);
    expect(drawn.api.callsOf('standing.release_list').at(-1)?.input).toMatchObject({
      ...input,
      state: 'leaves_later',
    });
    drawn.api.answer({ 'standing.release_list': releases([]) });
    await click(drawn, 'left-cancelled');
    expect(page.getByText('Everything it released has left.')).not.toBeNull();
    await show('held', {
      ...none,
      release_state: 'held',
      waits: {
        because: 'second_reader',
        says: 'The second reader stopped on a number.',
        check: null,
        breakpoint: null,
        held_under: null,
      },
    });
    expect(page.getByText(/The second reader stopped on a number\./)).not.toBeNull();
  });

  it('shows who removed a post and the outside removal text', async () => {
    const { placement } = releasedOf({});
    if (placement === null) throw new Error('The sample has no placement');
    const removalSource = `placement:${placement.id}:removal`;
    const removed = { at: '2027-01-09T16:36:00.000Z', by_whom: 'moderators', reason: 'Rule 3' };
    await draw(given, {
      'standing.release_list': releases(
        [
          releasedOf({
            placement: { ...placement, state: 'removed', removed },
            removal_source: removalSource,
          }),
        ],
        [
          {
            from: 'Moderators',
            source: removalSource,
            read_at: '2027-01-09T16:36:00.000Z',
            text: 'No self-promotion in this thread',
          },
        ],
      ),
    });
    expect(page.getByText(/^Removed Sat 9 Jan/)).not.toBeNull();
    expect(page.getByText('moderators')).not.toBeNull();
    expect(page.getByText('No self-promotion in this thread')).not.toBeNull();
  });

  it('pauses it, and says so', async () => {
    const drawn = await draw(given, { 'standing.pause': ok({ ...working, state: 'paused' }) });
    drawn.api.answer({ 'standing.get': ok({ ...given, state: 'paused' }) });
    await click(drawn, 'pause');
    expect(drawn.api.callsOf('standing.pause')[0]?.input).toEqual(input);
    expect(page.getByText('It is paused. What had not left yet is cancelled.')).not.toBeNull();
    expect(page.getByTestId('resume')).not.toBeNull();
  });

  it('ends it after it asked', async () => {
    const drawn = await draw(given, { 'standing.end': ok({ ...working, state: 'ended' }) });
    await click(drawn, 'end');
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect(drawn.api.callsOf('standing.end')).toHaveLength(0);
    drawn.api.answer({
      'standing.get': ok({
        ...given,
        state: 'ended',
        ended: { at: '2027-01-12T09:00:00.000Z', by: dana, reason: null, replaced_by_id: ids.mastodon },
      }),
    });
    await click(drawn, 'end-yes');
    expect(drawn.api.callsOf('standing.end')[0]?.input).toEqual(input);
    expect(page.queryByTestId('end-dialog')).toBeNull();
    expect(page.getByText(/^Dana Reyes ended it on/)).not.toBeNull();
    expect(page.getByRole('link', { name: 'Open the one that replaced it' }).getAttribute('href')).toBe(
      `/standing/${ids.mastodon}`,
    );
    expect(page.queryByTestId('tighten')).toBeNull();
  });

  it('renews it until a day that a person chose', async () => {
    const ends_at = '2027-03-01T12:00:00.000Z';
    const drawn = await draw(given, {
      'standing.renew': [needsConfirm('It works until Mon 1 Mar.'), ok({ ...working, ends_at })],
    });
    fireEvent.change(page.getByLabelText(/^Renew it until/), {
      target: { value: '2027-03-01' },
    });
    await drawn.settle();
    await click(drawn, 'renew');
    expect(drawn.api.callsOf('standing.renew').map(({ confirm }) => confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.renew').at(-1)).toMatchObject({
      input: { ...input, ends_at },
      confirm: true,
    });
    expect(page.getByText('It is renewed until Mon 1 Mar.')).not.toBeNull();
  });

  it('makes it stricter, and shows at the field what is looser', async () => {
    const drawn = await draw(given, {
      'standing.tighten': [
        refused('invalid', 'It can only become less than 300.', { field: 'budget_cents' }),
        ok({ ...working, budget_cents: 200 }),
      ],
    });
    expect(isOff('tighten')).toBe(true);
    await type(drawn, 'field-budget', '9');
    await click(drawn, 'tighten');
    expect(page.getByText('It can only become less than 300.')).not.toBeNull();
    await type(drawn, 'field-budget', '2');
    await click(drawn, 'tighten');
    expect(drawn.api.callsOf('standing.tighten').at(-1)?.input).toEqual({
      ...input,
      caps: working.caps,
      budget_cents: 200,
      ends_at: working.ends_at,
      hold_minutes: 0,
    });
    expect(page.getByText('It is stricter now.')).not.toBeNull();
  });

  it('does not overwrite what is typed when somebody else changes it', async () => {
    const drawn = await draw(given);
    await type(drawn, 'field-per_week', '2');
    drawn.api.answer({ 'standing.get': ok({ ...given, caps: { per_day: 1, per_week: 3 } }) });
    await drawn.event('standing.tightened', { kind: 'standing_approval', id: ids.bluesky });
    expect((page.getByTestId('field-per_week') as HTMLInputElement).value).toBe('2');
    expect(part('caps').getByText('1 of 3 this week')).not.toBeNull();
  });

  it('proposes a wider one from the same scope, and opens it', async () => {
    const drawn = await draw(given, {
      'standing.propose': ok({
        standing_approval: { ...proposed, id: ids.mastodon },
        is_new: true,
        examples_missing: 3,
        examples_started: 3,
      }),
    });
    await click(drawn, 'propose-again');
    const dialog = part('propose');
    const week = dialog.getByTestId('field-per_week');
    await drawn.user.clear(week);
    await drawn.user.type(week, '8');
    await type(drawn, 'propose-reason', 'Four went well');
    await click(drawn, 'propose-send');
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toMatchObject({
      kind: 'post_api',
      scope: working.scope,
      caps: { per_day: 1, per_week: 8 },
      ends_at: '2027-02-09T12:00:00.000Z',
      reason: 'Four went well',
    });
    expect(drawn.address()).toBe(`/standing/${ids.mastodon}`);
  });

  it('tells its history, and the events that the record does not keep', async () => {
    await draw(given, {
      'event.list': events([
        'standing.proposed',
        'standing.given',
        'standing.tightened',
        'standing.tightened',
      ]),
    });
    const history = part('history');
    expect(history.getByText('Given, by Dana Reyes')).not.toBeNull();
    expect(history.getByText('Every change of the last 14 days')).not.toBeNull();
    expect(history.getAllByText('Made stricter, by a person')).toHaveLength(2);
  });
});

describe('one that stopped', () => {
  it('names the trip and its cause, and is resumed after a person confirmed', async () => {
    const drawn = await draw(stopped, {
      'standing.resume': [needsConfirm('A post was removed.'), ok({ ...working, id: ids.mastodon })],
    });
    const note = part('paused');
    expect(note.getByText(/^It stopped itself on Sat 9 Jan/)).not.toBeNull();
    expect(note.getByRole('link').getAttribute('href')).toContain(ids.notePlaced);
    expect(note.getByText(/^Left by Dana Reyes until Thu 14 Jan/)).not.toBeNull();
    expect(part('trip-removed').getByText('This one stopped it')).not.toBeNull();
    await click(drawn, 'resume');
    expect(drawn.api.callsOf('standing.resume').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({ 'standing.get': ok({ ...stopped, state: 'active', paused: null }) });
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.resume').at(-1)).toMatchObject({
      input: { standing_approval_id: ids.mastodon },
      confirm: true,
    });
    expect(page.getByText('It works again.')).not.toBeNull();
  });

  it('says that a changed rule has to be read first', async () => {
    const { paused: pause } = stopped;
    if (pause === null) throw new Error('The sample is not paused');
    await draw({
      ...stopped,
      paused: { ...pause, trip: 'rule_changed', record: null, resume_refused_while: 'It is not read' },
    });
    expect(page.getByText(/^Read the changed rule first\./)).not.toBeNull();
    expect(part('paused').getByRole('link').getAttribute('href')).toBe(`/rulebook/${ids.mastodonPlace}`);
  });

  it('names the person who paused it', async () => {
    const { paused: pause } = stopped;
    if (pause === null) throw new Error('The sample is not paused');
    await draw({
      ...stopped,
      paused: { ...pause, by: omar, trip: null, says: null, reason: 'A quiet week' },
    });
    expect(part('paused').getByText(/^Omar Haddad paused it on/)).not.toBeNull();
    expect(part('paused').getByText('A quiet week')).not.toBeNull();
  });

  it('says what else stops it, that its scope is gone, and that it ends soon', async () => {
    await draw({
      ...given,
      stopped_by: 'Pause all outbound work',
      no_longer_possible: 'The account was removed.',
      ends_soon: true,
    });
    expect(part('stopped-by').getByText(/Pause all outbound work$/)).not.toBeNull();
    expect(part('stopped-by').getByRole('link').getAttribute('href')).toBe('/agents/control');
    expect(part('no-longer-possible').getByText('The account was removed.')).not.toBeNull();
    expect(part('ends-soon').getByText('It ends on Mon 1 Feb')).not.toBeNull();
  });

  it('says who declined it and why, and proposes the scope again', async () => {
    await draw({
      ...wave,
      state: 'declined',
      declined_at: '2027-01-12T08:00:00.000Z',
      declined_by: omar,
      decline_reason: 'Not before the launch',
    });
    expect(part('over').getByText(/^Omar Haddad declined it on/)).not.toBeNull();
    expect(part('over').getByText('Not before the launch')).not.toBeNull();
    expect(page.getByTestId('propose-again').textContent).toBe('Propose the scope again');
    expect(page.queryByTestId('give')).toBeNull();
  });
});

describe('the states', () => {
  it('waits with its own title', async () => {
    await draw(wave, { 'standing.get': stuck });
    expect(title()).toBe('One standing approval');
    expect(page.queryByTestId('scope')).toBeNull();
  });

  it('says that it is not here, or why it cannot be read', async () => {
    const drawn = await draw(wave, { 'standing.get': refused('not_found', 'There is no such record.') });
    expect(page.getByText(/^This standing approval is not here/)).not.toBeNull();
    drawn.unmount();
    await draw(wave, { 'standing.get': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('keeps the rest of the page when one part cannot be read', async () => {
    await draw(wave, { 'standing.preview': broken, 'run.get': refused('not_found', 'The run is gone.') });
    expect(page.getByTestId('scope')).not.toBeNull();
    expect(part('asked-by').getByText('The run is gone.')).not.toBeNull();
    expect(isOff('give')).toBe(false);
  });

  it('says no items instead of 0 items, and does not repeat the sentence on a phone', async () => {
    const empty = sample('standing.preview', {});
    const drawn = await draw(wave, { 'standing.preview': ok(empty) });
    expect(page.getByText(/no items would have left by itself/)).not.toBeNull();
    expect(page.queryByText(/0 items would have left/)).toBeNull();
    expect(page.getByText('Nothing like it was asked for in those days')).not.toBeNull();
    expect(page.getByText('Nothing inside the scope is planned yet')).not.toBeNull();
    drawn.unmount();

    const phone = await draw(wave);
    await phone.resize('phone');
    expect(
      part('preview').getAllByText(
        'From Tue 15 Dec to Mon 11 Jan, 7 items would have left by itself, and 1 would have waited for you.',
      ),
    ).toHaveLength(1);
  });

  it('keeps the last reading when it cannot be refreshed, and reads again on an event', async () => {
    const drawn = await draw(given);
    drawn.api.answer({ 'standing.get': away });
    await drawn.event('standing.paused', { kind: 'standing_approval', id: ids.bluesky });
    expect(page.getByTestId('scope')).not.toBeNull();
    drawn.api.answer({ 'standing.get': ok({ ...given, state: 'paused' }) });
    await drawn.event('standing.paused', { kind: 'standing_approval', id: ids.bluesky });
    expect(page.getByTestId('state').textContent).toBe('Paused');
  });

  it('is off for what changes something while the page is offline', async () => {
    const drawn = await draw(given);
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(isOff('pause')).toBe(true);
    expect(page.getByTestId('scope')).not.toBeNull();
  });
});
