import type { InputOf } from '@superseo/screens/define';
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
  counts,
  dana,
  horizon,
  ids,
  listed,
  paused,
  products,
  proposed,
  releasedOf,
  releases,
  type Standing,
  standingOf,
  working,
} from './samples.ts';

const all: Readonly<Record<string, readonly Standing[]>> = {
  active: [working],
  paused: [paused],
  proposed: [proposed],
  ended: [],
  declined: [],
};
const whole = (one: Standing) =>
  ok(sample('standing.get', { ...one, cap_ceiling: { per_day: 2, per_week: 9 } }));

const answers: Answers<'main'> = {
  'standing.list': ({ states }) => listed((states ?? Object.keys(all)).flatMap((state) => all[state] ?? [])),
  'standing.release_list': releases([releasedOf({})]),
  'standing.get': whole(working),
  'queue.runway_get': horizon,
  'settings.get': ok(sample('settings.get', { approver_rule: 'any_member' })),
  'product.list': products,
};
type Params = { state?: 'active' | 'proposed' | 'paused' | 'ended' | 'declined'; product?: string };
const draw = (params: Params = {}, more: Answers<'main'> = {}, person?: string) =>
  renderScreen('StandingApprovals', {
    params,
    answers: { ...answers, ...more },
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
type ListInput = InputOf<'main', 'standing.list'>;
const listsOf = (drawn: Drawn) => drawn.api.callsOf('standing.list').map(({ input }) => input as ListInput);
const title = () => page.getByRole('heading', { level: 1 }).textContent;

conformsToList('StandingApprovals', { answers });

describe('the page', () => {
  it('leads with what works, what is paused and what is proposed', async () => {
    const drawn = await draw();
    expect(title()).toBe('One standing approval is working. One is paused. One is proposed.');
    const card = part(`standing-${ids.bluesky}`);
    expect(card.getByText(working.sentence)).not.toBeNull();
    expect(card.getByText('0 of 1 today')).not.toBeNull();
    expect(card.getByText('1 of 4 this week')).not.toBeNull();
    expect(card.getByText('$0.52 of $3.00 spent')).not.toBeNull();
    expect(card.getByText('Dana Reyes, Mon 4 Jan')).not.toBeNull();
    expect(card.getByText(/^4 items, the last on .*11 Jan/)).not.toBeNull();
    expect(card.getByText('2 items')).not.toBeNull();
    expect(listsOf(drawn).map(({ states }) => states)).toContainEqual(['active']);
  });

  it('leads to the records of the card', async () => {
    await draw();
    const card = part(`standing-${ids.bluesky}`);
    const hrefOf = (name: string | RegExp) => card.getByRole('link', { name }).getAttribute('href');
    expect(hrefOf('Bluesky')).toBe(`/rulebook/${ids.blueskyPlace}`);
    expect(hrefOf('@hopsesh.codonic.dev')).toBe(`/accounts?account=${ids.account}`);
    expect(hrefOf(/^Open Posts through the API/)).toBe(`/standing/${ids.bluesky}`);
    expect(page.getByRole('link', { name: 'Everything that went out' }).getAttribute('href')).toBe(
      '/placements',
    );
  });

  it('names what went out by itself across all standing approvals, even on Proposed tab', async () => {
    const drawn = await draw({ state: 'proposed' });
    const out = part('went-out');
    expect(out.getByRole('link', { name: 'What is in 0.9, and when' }).getAttribute('href')).toBe(
      `/placements/${ids.notePlaced}`,
    );
    expect(out.getByText(/Seen live/)).not.toBeNull();
    expect(drawn.api.callsOf('standing.release_list')[0]?.input).toEqual({
      state: 'left',
      limit: 10,
    });
  });

  it('shows the tabs of Approvals with Standing chosen', async () => {
    await draw();
    expect(page.getByTestId('approvals-tab-pending').getAttribute('href')).toBe('/approvals');
    expect(page.getByTestId('approvals-tab-approved').getAttribute('href')).toBe('/approvals?state=approved');
    expect(page.getByTestId('approvals-tab-sent_back').getAttribute('href')).toBe(
      '/approvals?state=sent_back',
    );
    expect(page.getByTestId('approvals-tab-expired').getAttribute('href')).toBe('/approvals?state=expired');
    expect(page.getByTestId('approvals-tab-standing').getAttribute('aria-current')).toBe('page');
  });

  it('shows Runs alone until and First stop as visible text without duplicating RunsAloneSummary', async () => {
    await draw();
    expect(page.queryByTestId('runs-alone-summary')).toBeNull();
    const horizon = part('horizon');
    expect(horizon.getAllByText('Runs alone until Mon 1 Feb').length).toBeGreaterThanOrEqual(3);
    expect(
      horizon.getAllByText('First stop: Thu 14 Jan, MrFix: Email outreach').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('has the closed lists whole', async () => {
    await draw();
    const linesOf = (anchor: string) => part(anchor).getAllByRole('listitem').length;
    expect([linesOf('kinds'), linesOf('never'), linesOf('when'), linesOf('trips')]).toEqual([8, 7, 6, 8]);
  });

  it('says who may give one', async () => {
    await draw({}, { 'settings.get': ok(sample('settings.get', { approver_rule: 'admins' })) });
    expect(
      part('who').getByText('Only an owner or an admin may give, decline, renew or resume one.'),
    ).not.toBeNull();
    expect(part('who').getByText('Today: Dana Reyes and Omar Haddad.')).not.toBeNull();
  });
});

describe('the tabs and the filter', () => {
  it('opens a tab in the address, and lists the declined ones under Ended', async () => {
    const declined = standingOf({
      id: ids.nordic,
      state: 'declined',
      declined_at: '2027-01-11T10:00:00.000Z',
      declined_by: dana,
      decline_reason: 'Not before the launch.',
      given_at: null,
    });
    const drawn = await draw(
      {},
      {
        'standing.list': ({ states }) =>
          listed(states?.includes('declined') === true ? [declined] : [working], { ended: 2, declined: 1 }),
      },
    );
    expect(page.getByTestId('tab-ended').textContent).toContain('3');
    await click(drawn, 'tab-ended');
    expect(drawn.address()).toBe('/standing?state=ended');
    expect(listsOf(drawn).at(-1)?.states).toEqual(['ended', 'declined']);
    expect(page.getByText(/^Dana Reyes declined it on/)).not.toBeNull();
    expect(page.getByText('Not before the launch.')).not.toBeNull();
    await click(drawn, 'tab-declined');
    expect(drawn.address()).toBe('/standing?state=declined');
    expect(listsOf(drawn).at(-1)?.states).toEqual(['declined']);
  });

  it('keeps to one product even when the horizon cannot be read', async () => {
    const drawn = await draw({ product: 'hopsesh' }, { 'queue.runway_get': broken });
    const asked = listsOf(drawn);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(({ product_id }) => product_id === ids.hopsesh)).toBe(true);
    await drawn.press('All products');
    expect(drawn.address()).toBe('/standing');
    drawn.unmount();

    const refusedDrawn = await draw({ product: 'hopsesh' }, { 'queue.runway_get': refused('role', 'No') });
    expect(listsOf(refusedDrawn).every(({ product_id }) => product_id === ids.hopsesh)).toBe(true);
  });

  it('shows the product list failure instead of all products when filtering by product', async () => {
    const drawn = await draw({ product: 'hopsesh' }, { 'product.list': broken });
    expect(drawn.api.callsOf('standing.list')).toHaveLength(0);
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('says that there is no such product, and shows them all', async () => {
    const drawn = await draw({ product: 'gone' });
    expect(page.getByText('There is no product with the key gone. Every product is shown.')).not.toBeNull();
    expect(page.getByTestId(`standing-${ids.bluesky}`)).not.toBeNull();
    await drawn.press('Clear the filter');
    expect(drawn.address()).toBe('/standing');
  });

  it('shows how many of them it has, and the next page', async () => {
    const second = standingOf({ id: ids.mastodon });
    const drawn = await draw(
      {},
      {
        'standing.list': ({ cursor }) =>
          ok({
            items: cursor === undefined ? [working] : [second],
            next_cursor: cursor === undefined ? 'more' : null,
            counts: { ...counts, active: 2 },
            approver: { rule: 'any_member', members: [] },
            choices: null,
          }),
      },
    );
    expect(page.queryByTestId(`standing-${ids.mastodon}`)).toBeNull();
    await drawn.press(/more/i);
    expect(page.getByTestId(`standing-${ids.mastodon}`)).not.toBeNull();
  });
});

describe('the states', () => {
  it('says that nothing is given yet, and offers what is proposed', async () => {
    await draw(
      {},
      { 'standing.list': listed([], { active: 0, paused: 0 }), 'standing.release_list': releases([]) },
    );
    expect(title()).toBe('No standing approval is working. One is proposed.');
    expect(page.getByText(/which is a complete way to use the platform\. One is proposed/)).not.toBeNull();
    expect(page.getByRole('link', { name: 'Read what is proposed' }).getAttribute('href')).toBe(
      '/standing?state=proposed',
    );
    expect(page.getByText('Nothing has left by itself yet.')).not.toBeNull();
  });

  it('says it where there is none at all, and where the filter empties it', async () => {
    const none = { 'standing.list': listed([], { active: 0, paused: 0, proposed: 0 }) };
    const drawn = await draw({}, none);
    expect(title()).toBe('Nothing goes out by itself yet.');
    drawn.unmount();
    await draw({ product: 'mrfix' }, none);
    expect(page.getByText('No standing approval of this product is in this state.')).not.toBeNull();
  });

  it('waits for the list with its own title and no zero', async () => {
    await draw({}, { 'standing.list': stuck });
    expect(title()).toBe('Standing approvals');
    expect(page.getByTestId('tab-active').textContent).toBe('Active');
  });

  it('says why it cannot be read', async () => {
    const drawn = await draw({}, { 'standing.list': refused('role', 'You cannot read this.') });
    expect(page.getByText('You cannot read this.')).not.toBeNull();
    drawn.unmount();
    await draw({}, { 'standing.list': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('keeps the last reading when it cannot be refreshed', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'standing.list': away });
    await drawn.event('standing.tightened', { kind: 'standing_approval', id: ids.bluesky });
    expect(page.getByTestId(`standing-${ids.bluesky}`)).not.toBeNull();
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('is off for what changes something while the page is offline', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId(`pause-${ids.bluesky}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText(working.sentence)).not.toBeNull();
  });

  it('reads again when one changes', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('standing.list').length;
    await drawn.event('standing.paused', { kind: 'standing_approval', id: ids.bluesky });
    expect(drawn.api.callsOf('standing.list').length).toBeGreaterThan(before);
  });
});

describe('a card', () => {
  it('names the trip, its cause and who left it until when', async () => {
    await draw({ state: 'paused' });
    const card = part(`standing-${ids.mastodon}`);
    expect(card.getByText(/^It stopped itself on .*9 Jan/)).not.toBeNull();
    expect(card.getByText('A post it released was removed by the place or its moderators.')).not.toBeNull();
    expect(card.getByRole('link', { name: 'Open the post that caused it' }).getAttribute('href')).toBe(
      `/placements/${ids.notePlaced}`,
    );
    expect(card.getByText('Left by Dana Reyes until Thu 14 Jan')).not.toBeNull();
  });

  it('says who asks and why on a proposal, and where it is read', async () => {
    await draw({ state: 'proposed' });
    const card = part(`standing-${ids.nordic}`);
    expect(card.getByText('MrFix supervisor')).not.toBeNull();
    expect(card.getByText('You approved five emails of wave one as written.')).not.toBeNull();
    expect(card.getByText('At most 12 a day')).not.toBeNull();
    expect(card.getByText('$12.00 for its period')).not.toBeNull();
    expect(card.getByRole('link', { name: /^Read and give/ }).getAttribute('href')).toBe(
      `/standing/${ids.nordic}`,
    );
  });

  it('says that a cap is full, that something else stops it, and that the scope is gone', async () => {
    await draw(
      {},
      {
        'standing.list': listed([
          { ...working, used: { today: 1, this_week: 1 } },
          standingOf({ id: ids.mastodon, stopped_by: 'Pause all outbound work' }),
          standingOf({ id: ids.nordic, no_longer_possible: 'The account was removed.' }),
        ]),
      },
    );
    expect(part(`standing-${ids.bluesky}`).getByText(/^Its cap is full/)).not.toBeNull();
    expect(page.getByTestId(`stopped-by-${ids.mastodon}`).textContent).toContain('Pause all outbound work');
    expect(page.getByTestId(`no-longer-${ids.nordic}`).textContent).toContain('The account was removed.');
  });

  it('asks for a person where one ends soon and counts calendar days left accurately', async () => {
    const endingNotice = {
      notification_id: fixedId('notification', 'ending'),
      event: 'standing.ending_soon',
      urgency: 'needs_you' as const,
    };
    const drawn = await draw(
      {},
      {
        'standing.list': listed([
          { ...working, ends_soon: true, ends_at: '2027-01-14T12:00:00.000Z', notice: endingNotice },
        ]),
        'notification.snooze': ok(sample('notification.snooze', {})),
      },
    );
    const card = part(`standing-${ids.bluesky}`);
    expect(card.getByText('Needs you')).not.toBeNull();
    expect(card.getByText('It ends on Thu 14 Jan, and is never renewed by default.')).not.toBeNull();
    expect(card.getByText(/ends Thu 14 Jan, 2 days/)).not.toBeNull();
    await click(drawn, `leave-${ids.bluesky}`);
    fireEvent.change(part('leave').getByLabelText(/^Until/), { target: { value: '2027-01-18' } });
    await drawn.settle();
    await click(drawn, 'leave-do');
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: endingNotice.notification_id,
      until: '2027-01-18',
    });
  });

  it('stops leaving a paused standing approval notice early', async () => {
    const drawn = await draw(
      { state: 'paused' },
      { 'notification.snooze': ok(sample('notification.snooze', {})) },
    );
    await click(drawn, `leave-end-${ids.mastodon}`);
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: paused.notice?.notification_id,
      until: null,
    });
  });
});

describe('what a person does', () => {
  const input = { standing_approval_id: ids.bluesky };

  it('pauses one, and says so after its card went to another tab', async () => {
    const drawn = await draw({}, { 'standing.pause': ok({ ...working, state: 'paused' }) });
    drawn.api.answer({ 'standing.list': listed([], { active: 0, paused: 2 }) });
    await click(drawn, `pause-${ids.bluesky}`);
    expect(drawn.api.callsOf('standing.pause')[0]?.input).toEqual(input);
    expect(page.queryByTestId(`standing-${ids.bluesky}`)).toBeNull();
    expect(page.getByText('It is paused. What had not left yet is cancelled.')).not.toBeNull();
  });

  it('shows why a pause was refused, and tries again after no answer', async () => {
    const drawn = await draw({}, { 'standing.pause': refused('state', 'It has ended already.') });
    await click(drawn, `pause-${ids.bluesky}`);
    expect(page.getByText('It has ended already.')).not.toBeNull();
    drawn.api.answer({ 'standing.pause': broken });
    await click(drawn, `pause-${ids.bluesky}`);
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('asks before it resumes one, with the trip and what changed', async () => {
    const resume = { standing_approval_id: ids.mastodon };
    const drawn = await draw(
      { state: 'paused' },
      {
        'standing.resume': [
          needsConfirm(
            'It paused itself because a post was removed. What is inside goes out by itself again.',
          ),
          ok({ ...paused, state: 'active', paused: null }),
        ],
      },
    );
    await click(drawn, `resume-${ids.mastodon}`);
    expect(part('confirm').getByText(/^It paused itself because a post was removed/)).not.toBeNull();
    expect(drawn.api.callsOf('standing.resume').map(({ confirm }) => confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.resume').map((call) => [call.input, call.confirm])).toEqual([
      [resume, false],
      [resume, true],
    ]);
    expect(page.getByText('It works again.')).not.toBeNull();
  });

  it('renews one until a day, 28 days on without another choice', async () => {
    const ends_at = '2027-02-09T12:00:00.000Z';
    const drawn = await draw(
      {},
      {
        'standing.renew': [needsConfirm('It works until Tue 9 Feb.'), ok({ ...working, ends_at })],
      },
    );
    await click(drawn, `renew-${ids.bluesky}`);
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    await drawn.press('Renew until Tue 9 Feb');
    expect(drawn.api.callsOf('standing.renew').map(({ confirm }) => confirm)).toEqual([false]);
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.renew').at(-1)).toMatchObject({
      input: { ...input, ends_at },
      confirm: true,
    });
    expect(page.getByText(/renewed until Tue 9 Feb\.$/)).not.toBeNull();
    expect(page.queryByTestId('renew-dialog')).toBeNull();
  });

  it('declines a proposal with a reason, and not without one', async () => {
    const drawn = await draw(
      { state: 'proposed' },
      { 'standing.decline': ok({ ...proposed, state: 'declined' }) },
    );
    await click(drawn, `decline-${ids.nordic}`);
    expect(page.getByTestId('decline-send').getAttribute('aria-disabled')).toBe('true');
    await type(drawn, 'decline-reason', 'Not before the launch');
    await click(drawn, 'decline-send');
    expect(drawn.api.callsOf('standing.decline')[0]?.input).toEqual({
      standing_approval_id: ids.nordic,
      reason: 'Not before the launch',
    });
    expect(page.getByText(/: declined\.$/)).not.toBeNull();
  });

  it('makes one stricter, and shows at the field what is looser', async () => {
    const drawn = await draw(
      {},
      {
        'standing.tighten': [
          refused('invalid', 'It can only become lower than 4.', { field: 'caps.per_week' }),
          ok({ ...working, caps: { per_day: 1, per_week: 2 } }),
        ],
      },
    );
    await click(drawn, `tighten-${ids.bluesky}`);
    expect(page.getByText('Change a value first')).not.toBeNull();
    await type(drawn, 'field-per_week', '9');
    await click(drawn, 'tighten-send');
    expect(page.getByText('It can only become lower than 4.')).not.toBeNull();
    await type(drawn, 'field-per_week', '2');
    await click(drawn, 'tighten-send');
    expect(drawn.api.callsOf('standing.tighten').at(-1)?.input).toEqual({
      ...input,
      caps: { per_day: 1, per_week: 2 },
      budget_cents: 300,
      ends_at: working.ends_at,
      hold_minutes: 0,
    });
    expect(page.getByText(/: stricter now\.$/)).not.toBeNull();
  });

  it('does not overwrite what is typed when the record changes', async () => {
    const drawn = await draw();
    await click(drawn, `tighten-${ids.bluesky}`);
    await type(drawn, 'field-per_week', '2');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    drawn.api.answer({ 'standing.list': listed([{ ...working, caps: { per_day: 1, per_week: 3 } }]) });
    await drawn.event('standing.tightened', { kind: 'standing_approval', id: ids.bluesky });
    expect((page.getByTestId('field-per_week') as HTMLInputElement).value).toBe('2');
  });

  it('ends one after it asked, with the reason where one is given', async () => {
    const drawn = await draw({}, { 'standing.end': ok({ ...working, state: 'ended' }) });
    await click(drawn, `end-${ids.bluesky}`);
    expect(drawn.api.callsOf('standing.end')).toHaveLength(0);
    await type(drawn, 'end-reason', 'We stopped posting there');
    await click(drawn, 'end-send');
    expect(drawn.api.callsOf('standing.end')[0]?.input).toEqual({
      ...input,
      reason: 'We stopped posting there',
    });
    expect(page.getByText(/: ended\.$/)).not.toBeNull();
  });

  it('proposes one from the scope of another, and opens it', async () => {
    const drawn = await draw(
      {},
      {
        'standing.propose': ok({
          standing_approval: standingOf({ id: ids.mastodon, state: 'proposed' }),
          is_new: true,
          examples_missing: 3,
          examples_started: 3,
        }),
      },
    );
    await click(drawn, 'propose');
    await drawn.user.click(
      within(page.getByTestId('propose-mode')).getByRole('button', { name: 'Copy existing' }),
    );
    await drawn.user.selectOptions(part('propose-from').getByRole('combobox'), ids.bluesky);
    await drawn.settle();
    expect(page.getByText('Never above 9, by the rules of the place')).not.toBeNull();
    await type(drawn, 'field-per_week', '6');
    await type(drawn, 'field-budget', '4.50');
    await type(drawn, 'propose-reason', 'Two of them went well');
    await click(drawn, 'propose-send');
    expect(drawn.api.callsOf('standing.propose')[0]?.input).toEqual({
      product_id: ids.hopsesh,
      kind: 'post_api',
      venue_id: ids.blueskyPlace,
      account_id: ids.account,
      mailbox_id: null,
      route: 'api',
      scope: working.scope,
      caps: { per_day: 1, per_week: 6 },
      budget_cents: 450,
      ends_at: '2027-02-09T12:00:00.000Z',
      hold_minutes: 0,
      reason: 'Two of them went well',
    });
    expect(drawn.address()).toBe(`/standing/${ids.mastodon}`);
  });

  it('opens the full creation form where there is no scope to start from', async () => {
    const drawn = await draw({}, { 'standing.list': listed([], { active: 0, paused: 0, proposed: 0 }) });
    await click(drawn, 'propose');
    expect(page.queryByTestId('propose-mode')).toBeNull();
    expect(page.getByTestId('propose-new-send')).not.toBeNull();
  });

  it('is off with the rule in words for whom the rule leaves out', async () => {
    const may_approve = { allowed: false, why: 'Only an owner or an admin may answer.' };
    const drawn = await draw(
      { state: 'proposed' },
      { 'standing.list': listed([{ ...proposed, may_approve }]) },
      'member',
    );
    expect(page.getByTestId(`decline-${ids.nordic}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText('Only an owner or an admin may answer.')).not.toBeNull();
    drawn.unmount();
    await draw({}, { 'standing.list': listed([{ ...working, may_approve }]) }, 'member');
    expect(page.getByTestId(`renew-${ids.bluesky}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId(`pause-${ids.bluesky}`).getAttribute('aria-disabled')).not.toBe('true');
  });
});
