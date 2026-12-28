import { mainWords } from '@superseo/i18n/main';
import { broken, ok, personOf, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const params = { token: 'a-token', next: '/settings/access-log' };
const auth = { 'link/complete': ok({ open: '/settings/access-log' }) };
type Options = NonNullable<Parameters<typeof renderScreen<'SignInLink'>>[1]>;
const draw = (options: Options = {}) =>
  renderScreen('SignInLink', { person: null, params, auth, ...options });
const completions = ({ api }: Awaited<ReturnType<typeof draw>>) =>
  api.authCalls.filter(({ path }) => path === 'link/complete');

// They are those of `SignIn`, which the page reads by itself once it is drawn.
beforeAll(() => mainWords.load('en', 'SignIn'));

/** As `services/api/src/auth/plugin.ts` says it. */
const elsewhere =
  'It is a link of another browser. Nobody was signed in. Open the link in the browser that asked for it, or ask for a new one here.';

conformsToList('SignInLink', { params, auth });

describe('the link of an email', () => {
  it('signs in after a press, and opens what it led to', async () => {
    const drawn = await draw();
    // A mail program that opens the link signs nobody in, and the token does not stay in the address.
    expect(completions(drawn)).toHaveLength(0);
    expect(drawn.address()).toBe('/sign-in/link?next=%2Fsettings%2Faccess-log');
    drawn.api.setPerson(personOf('main', 'owner'));
    await drawn.press('Sign in');
    expect(completions(drawn)).toEqual([
      { path: 'link/complete', body: { token: 'a-token', next: '/settings/access-log' } },
    ]);
    expect(drawn.address()).toBe('/settings/access-log');
  });

  it('leads to an invitation, and to no other page of the sign-in', async () => {
    const open = '/sign-in/invitation?token=abc';
    const drawn = await draw({ auth: { 'link/complete': ok({ open }) } });
    drawn.api.setPerson(personOf('main', 'owner'));
    await drawn.press('Sign in');
    expect(drawn.address()).toBe(open);
    drawn.unmount();

    const other = await draw({ auth: { 'link/complete': ok({ open: '/sign-in/link?token=abc' }) } });
    other.api.setPerson(personOf('main', 'owner'));
    await other.press('Sign in');
    expect(other.address()).toBe('/today');
  });

  it.each([
    [
      'used or past its time',
      refused('expired', 'This link no longer works. Ask for a new one.'),
      'This link no longer works',
      'This link no longer works. Ask for a new one.',
    ],
    [
      'opened in another browser',
      refused('state', elsewhere, { needs: 'a link of another browser' }),
      'This link does not work in this browser',
      elsewhere,
    ],
  ])('offers a new one when it was %s', async (_, answer, title, words) => {
    const drawn = await draw({
      auth: {
        'link/complete': answer,
        link: ok({
          email: 'dana@codonic.test',
          sent_at: '2027-01-12T09:00:00.000Z',
          send_again_at: '2027-01-12T09:01:00.000Z',
          expires_at: '2027-01-12T09:15:00.000Z',
        }),
      },
    });
    await drawn.press('Sign in');
    // The whole of the note: nothing changed in the meantime, so nothing says so.
    expect(page.getByTestId('link-refused').textContent).toBe(words);
    // A dead link promises nothing any more.
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(title);
    expect(page.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await drawn.user.type(page.getByRole('textbox', { name: 'Work email' }), 'dana@codonic.test');
    await drawn.press('Email me a sign-in link');
    expect(drawn.api.authCalls.at(-1)).toEqual({
      path: 'link',
      body: { email: 'dana@codonic.test', next: '/settings/access-log' },
    });
  });

  it('keeps the link after too many tries, and after no answer', async () => {
    const drawn = await draw({
      auth: {
        'link/complete': refused('limit', 'Too many tries. Try again after the time given.', {
          retry_at: '2027-01-12T09:20:00.000Z',
        }),
      },
    });
    await drawn.press('Sign in');
    expect(within(page.getByTestId('link-refused')).getByText(/09:20/)).not.toBeNull();
    expect(page.getByRole('button', { name: 'Sign in' })).not.toBeNull();
    drawn.unmount();

    const lost = await draw({ auth: { 'link/complete': broken } });
    await lost.press('Sign in');
    await lost.press('Retry');
    expect(completions(lost)).toHaveLength(2);
  });

  it('says that there is none, when the page was loaded again', async () => {
    await draw({ params: {} });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('There is no link here');
    expect(page.getByTestId('sign-in-google')).not.toBeNull();
  });

  it('cannot be used with no connection', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByRole('button', { name: 'Sign in' }).getAttribute('aria-disabled')).toBe('true');
  });
});
