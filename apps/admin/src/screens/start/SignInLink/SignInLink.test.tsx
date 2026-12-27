import { adminWords } from '@superseo/i18n/admin';
import { ok, personOf } from '@superseo/screens/testing';
import { beforeAll, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const params = { token: 'a-token' };
const auth = { 'link/complete': ok({ open: '/customers' }) };

// They are those of `SignIn`, which the page reads by itself once it is drawn.
beforeAll(() => adminWords.load('en', 'SignIn'));

conformsToList('SignInLink', { params, auth });

it('signs in after a press, and opens what it led to', async () => {
  const drawn = await renderScreen('SignInLink', { person: null, params, auth });
  expect(drawn.address()).toBe('/sign-in/link');
  drawn.api.setPerson(personOf('admin', 'owner'));
  await drawn.press('Sign in');
  expect(drawn.address()).toBe('/customers');
});
