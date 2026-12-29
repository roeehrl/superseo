/** Every answer that an act can have, as a person meets it. Chapter 20 section 2. */
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  away,
  needsConfirm,
  ok,
  personOf,
  refused,
  released,
  signedInJustNow,
  waits,
} from '../src/testing/index.ts';
import { factOf, factsPage, product, renderScreen } from './sample.tsx';
import { cancelled, fingerprint, given, undone } from './yes.ts';

const one = 'Pad runs offline';
const button = `Confirm ${one}`;
const read = {
  'fact.list': factsPage([one]),
  'fact.names_get': ok({ own_names: [], other_products: [] }),
};
const done = ok({ fact: factOf(one, 'confirmed'), drafts_checked_again: 0 });
const text = () => document.body.textContent ?? '';
const draw = (answers: object, more: object = {}) =>
  renderScreen('ProductProfile', { params: { product }, answers: { ...read, ...answers }, ...more });

describe('an act', () => {
  it('asks first, says what it does and costs, and uses one key for both calls', async () => {
    const { api, press, user, settle } = await draw({
      'fact.confirm': (_: unknown, { confirm }: { confirm: boolean }) =>
        confirm ? done : needsConfirm('Three drafts are checked again.', 1_500_000),
    });
    await press(button);
    const dialog = page.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Three drafts are checked again.');
    expect(dialog.textContent).toContain('$1.50');
    // Enter does not say yes.
    await user.keyboard('{Enter}');
    await settle();
    expect(api.callsOf('fact.confirm')).toHaveLength(1);
    await press('Confirm the fact');
    const calls = api.callsOf('fact.confirm');
    expect(calls.map(({ confirm }) => confirm)).toEqual([false, true]);
    expect(new Set(calls.map(({ key }) => key)).size).toBe(1);
    expect(page.queryByRole('alertdialog')).toBeNull();
    expect(api.callsOf('fact.list')).toHaveLength(2);
    expect(text()).toContain('Confirmed');
  });

  it('keeps the ActAnswer live region mounted across idle and ok states', async () => {
    const { press } = await draw({ 'fact.confirm': done });
    const statusesBefore = page.getAllByRole('status');
    expect(statusesBefore.length).toBeGreaterThan(0);
    await press(button);
    const live = statusesBefore.find((node) => node.textContent?.includes('Confirmed'));
    expect(live).toBeDefined();
    expect(document.body.contains(live ?? null)).toBe(true);
  });

  it('does nothing when the person says no, and is a new act the next time', async () => {
    const { api, press } = await draw({ 'fact.confirm': needsConfirm('Three drafts are checked again.') });
    await press(button);
    await press('Cancel');
    expect(page.queryByRole('alertdialog')).toBeNull();
    await press(button);
    const keys = api.callsOf('fact.confirm').map(({ key }) => key);
    expect(new Set(keys).size).toBe(2);
  });

  it('tries again with the key of the first try', async () => {
    const { api, press } = await draw({ 'fact.confirm': [away, done] });
    await press(button);
    expect(text()).toContain('Trying again does it once at most.');
    await press('Retry');
    const [first, second] = api.callsOf('fact.confirm');
    expect(second?.key).toBe(first?.key);
    expect(text()).toContain('Confirmed');
  });

  it('undoes a decision', async () => {
    const { api, press } = await draw({ 'fact.confirm': done, 'decision.undo': undone });
    await press(button);
    await press('Undo');
    expect(api.callsOf('decision.undo')).toMatchObject([{ input: { decision_id: expect.any(String) } }]);
    expect(text()).toContain('Undone');
  });

  it('says that it waits for an approval, until when, and where', async () => {
    const { press, address } = await draw({ 'fact.confirm': waits() });
    await press(button);
    expect(text()).toContain('Waits for approval');
    expect(text()).toContain('14 Jan');
    await press('Open the request');
    expect(address()).toMatch(/^\/approvals\/[0-9a-f-]{36}$/);
  });

  it('says that it goes out by itself, and stops it', async () => {
    const { api, press } = await draw({ 'fact.confirm': released(), 'approval.cancel': ok(cancelled) });
    await press(button);
    expect(text()).toContain('10:00');
    await press('Stop it');
    expect(api.callsOf('approval.cancel')).toMatchObject([{ input: { approval_id: expect.any(String) } }]);
    expect(page.queryByRole('button', { name: 'Stop it' })).toBeNull();
  });

  it('omits links when waits or released answers point outside the app', async () => {
    const baseWaits = waits();
    const externalWaits = {
      ...baseWaits,
      approval: { ...baseWaits.approval, link: 'https://outside.example/approval' },
    };
    const waitsView = await draw({ 'fact.confirm': externalWaits });
    await waitsView.press(button);
    expect(text()).toContain('Waits for approval');
    expect(page.queryByRole('link', { name: 'Open the request' })).toBeNull();
    waitsView.unmount();

    const baseReleased = released();
    const externalReleased = {
      ...baseReleased,
      released_under: { ...baseReleased.released_under, link: 'https://outside.example/standing' },
    };
    const releasedView = await draw({ 'fact.confirm': externalReleased });
    await releasedView.press(button);
    expect(text()).toContain('10:00');
    expect(page.queryByRole('link', { name: 'Open the standing approval' })).toBeNull();
  });

  it.each([
    ['guardrail', 'A check stopped it.'],
    ['budget', 'The budget of the month is spent.'],
    ['limit', 'The plan has no more room.'],
    ['switch', 'Everything that goes out is paused.'],
    ['never', 'Nobody can do this.'],
    ['scope', 'It belongs to another product.'],
    ['level', 'This login may only read.'],
  ] as const)('gives the sentence of a refusal for %s', async (reason, sentence) => {
    const { press } = await draw({ 'fact.confirm': refused(reason, sentence) });
    await press(button);
    expect(text()).toContain(sentence);
  });

  it('reads the page again when something changed in the meantime', async () => {
    const { api, press } = await draw({ 'fact.confirm': refused('state', 'It was rejected a minute ago.') });
    await press(button);
    expect(text()).toContain('It was rejected a minute ago.');
    expect(text()).not.toContain('It changed in the meantime. This is how it is now.');
    expect(page.getByTestId('refusal').getAttribute('role')).toBe('alert');
    expect(api.callsOf('fact.list')).toHaveLength(2);
  });

  it('shows the default concurrency sentence when a state refusal has no server text', async () => {
    const { press } = await draw({
      'fact.confirm': { status: 'refused', refusal: { reason: 'state' } },
    });
    await press(button);
    expect(text()).toContain('It changed in the meantime. This is how it is now.');
    expect(page.getByTestId('refusal').getAttribute('role')).toBe('alert');
  });

  it('shows a busy indicator while an act is in flight', async () => {
    let finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const { user, settle } = await draw({ 'fact.confirm': () => pending });
    await user.click(page.getByRole('button', { name: button }));
    const busy = page.getByTestId('busy');
    expect(busy.getAttribute('role')).toBe('status');
    expect(busy.textContent).toContain('Working…');
    expect(busy.querySelector('svg')).not.toBeNull();
    finish(done);
    await settle();
    expect(page.queryByTestId('busy')).toBeNull();
    expect(text()).toContain('Confirmed');
  });

  it('is off below the role, with the reason beside it', async () => {
    const { api } = await draw({}, { person: 'viewer' });
    const control = page.getByRole('button', { name: button });
    expect(control.getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('Needs a member');
    expect(api.callsOf('fact.confirm')).toEqual([]);
  });

  it('is off without a connection, and nothing waits to be sent', async () => {
    const { platform, settle } = await draw({});
    platform.setOnline(false);
    await settle();
    expect(page.getByRole('button', { name: button }).getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('No connection');
    expect(text()).toContain('You are offline. This is from 09:00.');
    platform.setOnline(true);
    await settle();
    expect(page.getByRole('button', { name: button }).getAttribute('aria-disabled')).toBeNull();
  });

  it('goes to sign in when the session is over, and comes back', async () => {
    const { api, press, address, settle } = await draw({ 'fact.confirm': done });
    api.setPerson(null);
    await press(button);
    await settle();
    expect(address()).toBe(`/sign-in?next=${encodeURIComponent(`/p/${product}/profile`)}`);
  });
});

describe('a sensitive act', () => {
  it('asks for a new sign-in before anything is sent, unless one is recent', async () => {
    const old = await draw({});
    const { createAct } = await import('../src/data/act.ts');
    const act = createAct(old.engine, 'member.remove', () => ({}));
    await act.act({ membership_id: product });
    expect(old.address()).toMatch(/^\/sign-in\?fresh=true&next=/);
    expect(old.api.callsOf('member.remove')).toEqual([]);

    const fresh = await draw(
      {
        'member.remove': ok({
          membership_id: product,
          name: 'Sam Okafor',
          email: 'sam@codonic.example',
          role: 'member',
          state: 'removed',
          is_disabled: false,
          is_you: false,
          approves: 'nothing',
          signs_in_with: 'google',
          last_sign_in_at: null,
          last_active_at: null,
          joined_at: '2027-01-04T09:00:00.000Z',
          standing_approvals_paused: 0,
          was_backup_person: false,
          logins_ended: 0,
          tokens_ended: 0,
        }),
      },
      { person: personOf('main', 'owner', signedInJustNow) },
    );
    const second = createAct(fresh.engine, 'member.remove', () => ({}));
    await second.act({ membership_id: product });
    expect(second.store.get().state).toBe('ok');
  });

  it('waits for the lock of a phone before a yes', async () => {
    const { createAct } = await import('../src/data/act.ts');
    const { engine, platform, api } = await draw({ 'approval.give': given }, { onPhone: true });
    const give = createAct(engine, 'approval.give', () => ({}));
    platform.setUnlock('no');
    await give.act({ approval_id: product, fingerprint });
    expect(give.store.get().state).toBe('idle');
    platform.setUnlock('none');
    await give.act({ approval_id: product, fingerprint });
    expect(give.store.get().state).toBe('no_lock');
    expect(api.callsOf('approval.give')).toEqual([]);
    platform.setUnlock('yes');
    await give.act({ approval_id: product, fingerprint });
    expect(give.store.get().state).toBe('ok');
    expect(platform.seen.asked_to_unlock).toHaveLength(3);
  });

  it('sends the yes at once, because the lock is the confirm step, and asks for the lock again at Retry', async () => {
    const { createAct } = await import('../src/data/act.ts');
    const { engine, platform, api } = await draw({ 'approval.give': [away, given] }, { onPhone: true });
    const give = createAct(engine, 'approval.give', () => ({ forgets: true }));
    const input = { approval_id: product, fingerprint };
    platform.setUnlock('yes');
    await give.act(input);
    expect(give.store.get().state).toBe('failed');
    // Somebody else holds the phone now.
    platform.setUnlock('no');
    await give.retry();
    await give.act(input);
    expect(give.store.get().state).toBe('failed');
    expect(api.callsOf('approval.give')).toHaveLength(1);
    platform.setUnlock('yes');
    await give.act(input);
    expect(give.store.get().state).toBe('ok');
    const calls = api.callsOf('approval.give');
    expect(calls.map(({ confirm }) => confirm)).toEqual([true, true]);
    // The first try may have arrived, so it is the same act.
    expect(calls[1]?.key).toBe(calls[0]?.key);
    expect(platform.seen.asked_to_unlock).toHaveLength(4);
  });

  it('omits answer data from stored ok state when forgetsAnswer is true while still passing it to onDone', async () => {
    const { createAct } = await import('../src/data/act.ts');
    const seen: unknown[] = [];
    const { engine } = await draw({
      'billing.portal_open': ok({
        url: 'https://sandbox.checkout.codonic.dev/pay/single-use-secret',
        expires_at: '2027-01-12T10:00:00.000Z',
        opens: 'checkout',
      }),
    });
    const act = createAct(engine, 'billing.portal_open', () => ({
      forgets: true,
      forgetsAnswer: true,
      onDone: (data) => seen.push(data),
    }));
    await act.act({});
    expect(seen).toMatchObject([{ url: 'https://sandbox.checkout.codonic.dev/pay/single-use-secret' }]);
    const stored = act.store.get();
    expect(stored.state).toBe('ok');
    expect('data' in stored).toBe(false);
    expect(JSON.stringify(stored)).not.toContain('single-use-secret');
  });
});

describe('one act for every row of a list', () => {
  const two = 'Pad has a trial';
  it('keeps the key and the failure of each row that got no answer', async () => {
    const answers = new Map<string, unknown[]>([
      [factOf(one).id, [away, done]],
      [factOf(two).id, [done]],
    ]);
    const { api, press } = await draw({
      'fact.list': factsPage([one, two]),
      'fact.confirm': ({ fact_id }: { fact_id: string }) => answers.get(fact_id)?.shift(),
    });
    await press(button);
    expect(text()).toContain('Trying again does it once at most.');
    await press(`Confirm ${two}`);
    expect(text()).toContain('Confirmed');
    // The first is still not known, and says so in its own row.
    const row = (name: string) => page.getByTestId(`fact-${factOf(name).id}`);
    expect(row(one).textContent).toContain('Trying again does it once at most.');
    expect(row(two).textContent).not.toContain('Trying again');
    await press('Retry');
    const calls = api.callsOf('fact.confirm').filter(({ input }) => 'fact_id' in (input as object));
    expect(calls).toHaveLength(3);
    expect(calls[2]?.input).toEqual(calls[0]?.input);
    expect(calls[2]?.key).toBe(calls[0]?.key);
    expect(text()).not.toContain('Trying again');
  });

  it('keeps the key when the person closes the question of a second try', async () => {
    const { createAct } = await import('../src/data/act.ts');
    const { engine, api } = await draw({
      'fact.confirm': [needsConfirm('Three.'), away, needsConfirm('Three.')],
    });
    const core = createAct(engine, 'fact.confirm', () => ({}));
    const input = { fact_id: product };
    await core.act(input);
    await core.confirm();
    expect(core.store.get().state).toBe('failed');
    await core.act(input);
    expect(core.store.get().state).toBe('asks');
    core.close();
    await core.act(input);
    expect(new Set(api.callsOf('fact.confirm').map(({ key }) => key)).size).toBe(1);
  });
});
