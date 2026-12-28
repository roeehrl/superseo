import { mainWords } from '@superseo/i18n/main';
import { broken, ok, personOf, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const invitation = {
  org_name: 'Codonic',
  email: 'new@codonic.test',
  role: 'member',
  state: 'open',
  expires_at: '2027-01-19T09:00:00.000Z',
};
const params = { token: 'an-invitation' };
const auth = {
  invitation: ok(invitation),
  'invitation/accept': ok({ open: '/today' }),
  'google/start': ok({ url: 'https://accounts.google.com/o/oauth2/v2/auth' }),
};
const newcomer = personOf('main', 'member', { org_id: null, role: null, organizations: [] });
type Options = NonNullable<Parameters<typeof renderScreen<'SignInInvitation'>>[1]>;
const draw = (options: Options = {}) =>
  renderScreen('SignInInvitation', { person: null, params, auth, ...options });

// They are those of `SignIn`, which the page reads by itself once it is drawn.
beforeAll(() => mainWords.load('en', 'SignIn'));

conformsToList('SignInInvitation', { params, auth });

describe('an invitation', () => {
  it('says who invites, as what and until when, and takes the token out of the address', async () => {
    const drawn = await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Codonic invites you');
    const card = within(page.getByTestId('invitation'));
    for (const words of ['Member', 'new@codonic.test', 'Tue 19 Jan, 09:00'])
      expect(card.getByText(words)).not.toBeNull();
    expect(drawn.address()).toBe('/sign-in/invitation');
    expect(page.queryByTestId('accept')).toBeNull();
  });

  it('brings whoever signs in first back to it', async () => {
    const drawn = await draw();
    await drawn.press('Continue with Google');
    expect(drawn.api.authCalls.at(-1)).toEqual({
      path: 'google/start',
      body: { next: '/sign-in/invitation?token=an-invitation' },
    });
  });

  it('is accepted by who is signed in, and opens the organization', async () => {
    const drawn = await draw({ person: newcomer });
    expect(page.getByText('You are signed in as Sample member.')).not.toBeNull();
    expect(page.queryByTestId('sign-in-google')).toBeNull();
    drawn.api.setPerson(personOf('main', 'member'));
    await drawn.press('Join Codonic');
    expect(drawn.api.authCalls.at(-1)).toEqual({
      path: 'invitation/accept',
      body: { token: 'an-invitation' },
    });
    expect(drawn.address()).toBe('/today');
  });

  it('is not for another address, whose owner can sign out and come back', async () => {
    const drawn = await draw({
      person: newcomer,
      auth: {
        ...auth,
        'invitation/accept': refused('role', 'Sign in with new@codonic.test to accept this invitation.', {
          needs: 'the invited address',
        }),
      },
    });
    await drawn.press('Join Codonic');
    expect(page.getByTestId('accept-refused').textContent).toBe(
      'This invitation is for another addressSign in with new@codonic.test to accept this invitation.',
    );
    await drawn.press('Sign in as somebody else');
    expect(page.getByTestId('sign-in-google')).not.toBeNull();
    expect(page.getByTestId('invitation')).not.toBeNull();
    expect(drawn.address()).toBe('/sign-in/invitation');
  });

  it('says what stands against it, and not that something changed', async () => {
    const drawn = await draw({
      person: newcomer,
      auth: {
        ...auth,
        'invitation/accept': refused('state', 'You are a member of this organization already.'),
      },
    });
    await drawn.press('Join Codonic');
    expect(page.getByTestId('accept-refused').textContent).toBe(
      'You are a member of this organization already.',
    );
  });

  it.each([
    ['accepted', 'This invitation was accepted already.'],
    ['cancelled', 'This invitation was taken back. Ask an owner for a new one.'],
    ['expired', 'This invitation is past its time. Ask an owner for a new one.'],
  ])('cannot be accepted when it is %s', async (state, words) => {
    const drawn = await draw({ person: 'owner', auth: { invitation: ok({ ...invitation, state }) } });
    expect(page.getByText(words)).not.toBeNull();
    expect(page.queryByTestId('accept')).toBeNull();
    if (state !== 'accepted') return;
    await drawn.press('Open SuperSEO');
    expect(drawn.address()).toBe('/today');
  });

  it('waits for the answer with nothing read into it', async () => {
    await draw({ auth: { invitation: stuck } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('An invitation');
    expect(page.queryByTestId('invitation')).toBeNull();
  });

  it('says that it is not there, and that no answer came', async () => {
    const gone = await draw({ auth: { invitation: refused('not_found', 'There is no such invitation.') } });
    expect(page.getByText('There is no such invitation.')).not.toBeNull();
    gone.unmount();
    const lost = await draw({ auth: { invitation: broken } });
    await lost.press('Retry');
    expect(lost.api.authCalls.filter(({ path }) => path === 'invitation')).toHaveLength(2);
    lost.unmount();
    await draw({ params: {} });
    expect(page.getByTestId('no-invitation')).not.toBeNull();
  });

  it('cannot be accepted with no connection', async () => {
    const drawn = await draw({ person: newcomer });
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByRole('button', { name: 'Join Codonic' }).getAttribute('aria-disabled')).toBe('true');
  });
});
