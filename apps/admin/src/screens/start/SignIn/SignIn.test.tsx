import { ok, personOf } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const auth = { 'google/start': ok({ url: 'https://accounts.google.com/o/oauth2/v2/auth' }) };
const draw = (options: NonNullable<Parameters<typeof renderScreen<'SignIn'>>[1]> = {}) =>
  renderScreen('SignIn', { person: null, auth, ...options });

conformsToList('SignIn', { auth });

it('is the platform’s own sign-in, with its shorter session', async () => {
  const drawn = await draw({ params: { next: '/operations' } });
  expect(page.getByRole('heading', { level: 1 }).textContent).toBe('The platform’s own side of SuperSEO.');
  expect(
    page.getByText('You stay signed in for 12 hours, or until 1 hour go by without use.', { exact: false }),
  ).not.toBeNull();
  expect(page.queryByText('No account? An owner invites you.')).toBeNull();
  await drawn.press('Continue with Google');
  expect(drawn.api.authCalls).toContainEqual({ path: 'google/start', body: { next: '/operations' } });
});

it('says that an address has no place here', async () => {
  await draw({ params: { error: 'not_staff' } });
  expect(page.getByText('This address has no place in the admin app')).not.toBeNull();
});

it('sends on whoever is signed in, for this app has no organizations', async () => {
  const { address } = await draw({ person: personOf('admin', 'support') });
  expect(address()).not.toContain('/sign-in');
});

it('shows no cancel link on the admin app even when cancelUrl is set', async () => {
  await draw({ cancelUrl: 'https://sandbox.checkout.codonic.dev/pay/cancel/superseo' });
  expect(page.queryByTestId('cancel-purchase')).toBeNull();
  expect(page.queryByRole('link', { name: 'ביטול עסקה' })).toBeNull();
});
