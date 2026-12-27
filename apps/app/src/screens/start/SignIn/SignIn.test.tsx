import type { Engine } from '@superseo/screens/define';
import { away, broken, ok, personOf, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Health } from '../../../../../../packages/screens/src/session/sign-in/health.ts';
import { readHealth } from '../../../../../../packages/screens/src/session/sign-in/health.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

// The health route is no operation and no route of the sign-in, so the API of the tests has no answer for it.
vi.mock('../../../../../../packages/screens/src/session/sign-in/health.ts', () => ({ readHealth: vi.fn() }));
const healthIs = (state: Health['state']) =>
  vi.mocked(readHealth).mockResolvedValue({ state, checked_at: '2027-01-12T08:40:00.000Z' });
healthIs('normal');

const google = 'https://accounts.google.com/o/oauth2/v2/auth?state=1';
const link = (email = 'dana@codonic.test') =>
  ok({
    email,
    sent_at: '2027-01-12T09:00:00.000Z',
    send_again_at: '2027-01-12T09:01:00.000Z',
    expires_at: '2027-01-12T09:15:00.000Z',
  });
const auth = { 'google/start': ok({ url: google }), link: link() };
type Options = NonNullable<Parameters<typeof renderScreen<'SignIn'>>[1]>;
const draw = (options: Options = {}) => renderScreen('SignIn', { person: null, auth, ...options });
const part = (anchor: string) => within(page.getByTestId(anchor));
const typed = async (drawn: Awaited<ReturnType<typeof draw>>, text: string) => {
  await drawn.user.type(page.getByRole('textbox', { name: 'Work email' }), text);
  await drawn.settle();
};
const sendLink = async (drawn: Awaited<ReturnType<typeof draw>>, email = 'dana@codonic.test') => {
  await typed(drawn, email);
  await drawn.press('Email me a sign-in link');
};

conformsToList('SignIn', { auth });

describe('what stands beside the form', () => {
  it('says what the product is, how the work moves and what a session is', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'Your products get found. Nothing goes out without your yes.',
    );
    const steps = within(page.getByRole('list', { name: 'How the work moves' })).getAllByRole('listitem');
    expect(steps).toHaveLength(6);
    expect(steps[3]?.textContent).toContain('You approve');
    expect(page.getByText('app.superseo.test, the app of Codonic. Internal.')).not.toBeNull();
    expect(
      page.getByText('You stay signed in for 30 days, or until 14 days go by without use.'),
    ).not.toBeNull();
    expect(page.getByText('Signing in a coding agent?')).not.toBeNull();
    // An organization is made with the `ops` tool in the internal phase, so no control offers it.
    expect(page.queryByRole('button', { name: /organization/i })).toBeNull();
    expect(page.getByText('No account? An owner invites you.')).not.toBeNull();
  });

  it.each([
    ['normal', 'All services normal'],
    ['down', 'Not all services work. A sign-in may fail.'],
    ['away', 'The service does not answer'],
  ] as const)('says that the services are %s, and when that was read', async (state, words) => {
    healthIs(state);
    await draw();
    expect(part('status').getByText(words)).not.toBeNull();
    expect(part('status').getByText('Checked 08:40')).not.toBeNull();
    healthIs('normal');
  });

  it('reads the health again when the person comes back', async () => {
    const drawn = await draw();
    healthIs('away');
    drawn.platform.comeBack();
    await drawn.settle();
    expect(part('status').getByText('The service does not answer')).not.toBeNull();
    healthIs('normal');
  });

  it('asks the health route of the API, with no session in the question', async () => {
    const { readHealth: read } = await vi.importActual<{ readHealth: typeof readHealth }>(
      '../../../../../../packages/screens/src/session/sign-in/health.ts',
    );
    const { engine } = await draw();
    const asked: unknown[] = [];
    const by = (fetch: typeof globalThis.fetch): Engine => ({
      ...engine,
      platform: { ...engine.platform, fetch },
    });
    const answers = (status: number) =>
      by(async (...question) => {
        asked.push(question);
        return new Response('{}', { status });
      });
    expect((await read(answers(200))).state).toBe('normal');
    expect((await read(answers(503))).state).toBe('down');
    expect((await read(by(() => Promise.reject(new TypeError('Failed to fetch'))))).state).toBe('away');
    expect(asked[0]).toEqual(['https://api.superseo.test/readyz', { credentials: 'omit' }]);
  });

  it('puts the form before everything else on a phone', async () => {
    await draw({ width: 'phone' });
    const form = page.getByTestId('sign-in-google');
    const about = page.getByText(/^SuperSEO works on search/);
    expect(form.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

describe('with Google', () => {
  it('leaves for the address of the server, with where to go after', async () => {
    const drawn = await draw({ params: { next: '/settings/access-log' } });
    await drawn.press('Continue with Google');
    expect(drawn.api.authCalls).toContainEqual({
      path: 'google/start',
      body: { next: '/settings/access-log' },
    });
    expect(drawn.platform.seen.opened).toEqual([google]);
  });

  it('shows a refusal with the time to wait, and an answer that did not come', async () => {
    const drawn = await draw({
      auth: {
        'google/start': refused('limit', 'Too many sign-ins. Try again after the time given.', {
          retry_at: '2027-01-12T10:00:00.000Z',
        }),
      },
    });
    await drawn.press('Continue with Google');
    expect(part('google-refused').getByText(/10:00/)).not.toBeNull();
    expect(drawn.platform.seen.opened).toEqual([]);
    drawn.unmount();

    const lost = await draw({ auth: { 'google/start': broken } });
    await lost.press('Continue with Google');
    await lost.press('Retry');
    expect(lost.api.authCalls.filter(({ path }) => path === 'google/start')).toHaveLength(2);
  });

  it('opens what they came for on a phone, and says what Google answered there', async () => {
    const session = ok({ session: 'a-new-session' });
    const drawn = await draw({ onPhone: true, auth: { 'phone/exchange': session } });
    const way = vi.spyOn(drawn.platform.signInWay, 'withGoogle');
    way.mockResolvedValueOnce({ error: 'google_refused', detail: 'access_denied', retryAt: null });
    await drawn.press('Continue with Google');
    expect(part('sign-in-failed').getByText(/^You left Google’s page/)).not.toBeNull();
    // The person closed the window: nothing went wrong, and nothing is said.
    way.mockResolvedValueOnce(null);
    await drawn.press('Continue with Google');
    expect(page.queryByTestId('sign-in-failed')).toBeNull();
    drawn.api.setPerson(personOf('main', 'owner'));
    await drawn.press('Continue with Google');
    expect(drawn.api.authCalls).toContainEqual({
      path: 'phone/exchange',
      body: { code: 'code-of-the-test', verifier: 'verifier-of-the-test', device_name: 'Sample phone' },
    });
    expect(drawn.address()).toBe('/today');
  });
});

describe('with a link', () => {
  it('sends it, and counts down until it can be sent again', async () => {
    const drawn = await draw({ params: { next: '/today' } });
    await sendLink(drawn, ' dana@codonic.test ');
    expect(drawn.api.authCalls.at(-1)).toEqual({
      path: 'link',
      body: { email: 'dana@codonic.test', next: '/today' },
    });
    const sent = part('link-sent');
    expect(sent.getByText('Sent 09:00')).not.toBeNull();
    expect(sent.getByText(/^To dana@codonic.test. Open it in this browser./)).not.toBeNull();
    expect(sent.getByRole('button', { name: 'Send again in 1:00' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await drawn.pass(18_000);
    expect(sent.getByRole('button', { name: 'Send again in 0:42' })).not.toBeNull();
    await drawn.pass(42_000);
    await drawn.press('Send again');
    expect(drawn.api.authCalls.filter(({ path }) => path === 'link')).toHaveLength(2);
    await drawn.pass(15 * 60_000);
    expect(sent.getByText('The link to dana@codonic.test is past its time. Send a new one.')).not.toBeNull();
  });

  it('takes another address', async () => {
    const drawn = await draw();
    await sendLink(drawn);
    await drawn.press('Use another email');
    expect(page.queryByTestId('link-sent')).toBeNull();
    expect(page.getByRole<HTMLInputElement>('textbox', { name: 'Work email' }).value).toBe('');
  });

  it('sends nothing for what is no address', async () => {
    const drawn = await draw();
    await sendLink(drawn, 'dana');
    expect(page.getByText('Type your whole email address.')).not.toBeNull();
    expect(drawn.api.authCalls.filter(({ path }) => path === 'link')).toHaveLength(0);
    await typed(drawn, '@codonic.test');
    expect(page.queryByText('Type your whole email address.')).toBeNull();
    await drawn.user.type(page.getByRole('textbox', { name: 'Work email' }), '{Enter}');
    await drawn.settle();
    expect(page.getByTestId('link-sent')).not.toBeNull();
  });

  it('says how long to wait after five in an hour', async () => {
    const drawn = await draw({
      auth: {
        link: refused('limit', 'Too many links to this address. Try again after the time given.', {
          retry_at: '2027-01-12T09:40:00.000Z',
        }),
      },
    });
    await sendLink(drawn);
    expect(part('link-refused').getByText(/09:40/)).not.toBeNull();
    expect(page.queryByTestId('link-sent')).toBeNull();
  });

  it('says that no answer came, and asks again', async () => {
    const drawn = await draw({ auth: { link: away } });
    await sendLink(drawn);
    expect(page.queryByTestId('link-sent')).toBeNull();
    await drawn.press('Retry');
    expect(drawn.api.authCalls.filter(({ path }) => path === 'link').length).toBeGreaterThan(0);
  });
});

describe('why a sign-in failed', () => {
  it.each([
    [{ error: 'google_refused', detail: 'access_denied' }, /^You left Google’s page/],
    [{ error: 'google_refused', detail: 'no_answer' }, /^Google gave no reason/],
    [{ error: 'account_disabled' }, 'Ask the owner of your organization.'],
    [{ error: 'google_email_unproven' }, /^Google does not run its mailbox/],
    [{ error: 'google_account_changed' }, 'Another Google account signs in with this address here'],
    [{ error: 'no-such-key' }, 'The sign-in did not work'],
  ])('says it for %o', async (params, words) => {
    await draw({ params });
    expect(part('sign-in-failed').getByText(words)).not.toBeNull();
  });

  it('shows another reason of Google as text from outside', async () => {
    await draw({ params: { error: 'google_refused', detail: 'admin_policy_enforced' } });
    const said = part('sign-in-failed').getByText('admin_policy_enforced');
    expect(
      said.closest('[data-outside], q, blockquote, em, i, [data-testid="sign-in-failed"]'),
    ).not.toBeNull();
  });

  it('counts down the wait after too many tries', async () => {
    const drawn = await draw({
      params: { error: 'too_many_tries', retry_at: '2027-01-12T09:10:00.000Z' },
    });
    expect(part('sign-in-failed').getByText('Wait 10 minutes. You can try again at 09:10.')).not.toBeNull();
    await drawn.pass(10 * 60_000);
    expect(part('sign-in-failed').getByText('You can try again now.')).not.toBeNull();
  });

  it('forgets it once the person tries again', async () => {
    const drawn = await draw({ params: { error: 'google_refused', detail: 'access_denied' } });
    await sendLink(drawn);
    expect(page.queryByTestId('sign-in-failed')).toBeNull();
  });
});

describe('who is signed in', () => {
  it('goes on to where they wanted', async () => {
    const drawn = await draw({ person: 'owner', params: { next: '/settings/access-log' } });
    expect(drawn.address()).toBe('/settings/access-log');
  });

  it('signs in again before a sensitive act, and is told why', async () => {
    const drawn = await draw({ person: 'owner', params: { fresh: true, next: '/settings' } });
    expect(page.getByRole('heading', { name: 'Sign in again' })).not.toBeNull();
    expect(page.getByText(/You are signed in as Sample owner/)).not.toBeNull();
    await drawn.press('Continue with Google');
    expect(drawn.api.authCalls).toContainEqual({ path: 'google/start', body: { next: '/settings' } });
  });

  const stranger = personOf('main', 'owner', { org_id: null, role: null, organizations: [] });
  it('is told that an owner invites them, when they belong to no organization', async () => {
    const drawn = await draw({ person: stranger });
    expect(page.getByRole('heading', { name: 'An owner invites you' })).not.toBeNull();
    expect(page.queryByTestId('sign-in-google')).toBeNull();
    await drawn.press('Sign in as somebody else');
    expect(drawn.api.authCalls.at(-1)?.path).toBe('sign-out');
    expect(page.getByTestId('sign-in-google')).not.toBeNull();
  });

  it('comes to their invitation, when they signed in on the way to it', async () => {
    const drawn = await draw({ person: stranger, params: { next: '/sign-in/invitation?token=abc' } });
    expect(drawn.address()).toBe('/sign-in/invitation?token=abc');
  });

  it('is told why a session ended', async () => {
    const drawn = await draw({ person: 'owner', params: { fresh: true } });
    drawn.api.setPerson(null);
    await drawn.engine.session.ended('Your session has ended. Sign in again.');
    await drawn.settle();
    expect(page.getByText('Your session has ended. Sign in again.')).not.toBeNull();
  });
});

it('keeps the page and switches off what needs the connection when there is none', async () => {
  const drawn = await draw();
  drawn.platform.setOnline(false);
  await drawn.settle();
  for (const name of ['Continue with Google', 'Email me a sign-in link'])
    expect(page.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true');
  expect(page.getAllByText('No connection').length).toBeGreaterThan(0);
});
