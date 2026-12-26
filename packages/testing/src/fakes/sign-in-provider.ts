/**
 * Google sign-in, as the browser and the server meet it: the page where a person picks an account, and the
 * address that gives an ID token for a code. `fetch` answers for Google's token address alone.
 *
 *   const google = createFakeGoogle({ clock });
 *   const back = google.approve(startUrl, { sub: '1', email: 'dana@gmail.com' });   the address to open next
 */
import { createHash } from 'node:crypto';

export interface FakeGooglePerson {
  readonly sub: string;
  readonly email: string;
  readonly email_verified?: boolean;
  readonly name?: string;
  /** The Workspace domain that runs the account. */
  readonly hd?: string;
}

const tokenAddress = 'https://oauth2.googleapis.com/token';
const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

export function createFakeGoogle(options: { clock: { now(): Date } }) {
  const codes = new Map<string, { query: URLSearchParams; person: FakeGooglePerson }>();
  const asked: string[] = [];
  let claims: Readonly<Record<string, unknown>> = {};
  let down = false;

  /** The page that a sign-in opens, and where it sends the browser back to. */
  function backTo(startUrl: string, answer: Readonly<Record<string, string>>): string {
    const start = new URL(startUrl);
    if (start.origin !== 'https://accounts.google.com') throw new Error(`Not Google: ${start.origin}`);
    const url = new URL(start.searchParams.get('redirect_uri') ?? '');
    url.searchParams.set('state', start.searchParams.get('state') ?? '');
    for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
    return url.href;
  }

  async function answer(input: Parameters<typeof fetch>[0], init: RequestInit = {}): Promise<Response> {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== tokenAddress) throw new Error(`The fake of Google does not answer for ${new URL(url).host}`);
    asked.push(url);
    if (down) return Response.json({ error: 'backend_error' }, { status: 503 });
    const form = new URLSearchParams(String(init.body));
    const held = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? '');
    const challenge = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url');
    const good =
      held !== undefined &&
      form.get('grant_type') === 'authorization_code' &&
      form.get('client_id') === held.query.get('client_id') &&
      form.get('redirect_uri') === held.query.get('redirect_uri') &&
      (form.get('client_secret') ?? '') !== '' &&
      held.query.get('code_challenge_method') === 'S256' &&
      challenge === held.query.get('code_challenge');
    if (!good) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const now = Math.floor(options.clock.now().getTime() / 1000);
    const token = {
      iss: 'https://accounts.google.com',
      aud: held.query.get('client_id'),
      iat: now,
      exp: now + 3600,
      email_verified: true,
      ...held.person,
      ...claims,
    };
    return Response.json({
      access_token: 'an access token',
      token_type: 'Bearer',
      expires_in: 3599,
      id_token: `${part({ alg: 'RS256' })}.${part(token)}.${Buffer.from('signature').toString('base64url')}`,
    });
  }

  return {
    fetch: answer as typeof fetch,
    /** The person picks this account. Answers the address that Google opens next. */
    approve(startUrl: string, person: FakeGooglePerson): string {
      const code = `code-${codes.size + 1}-${asked.length}`;
      codes.set(code, { query: new URL(startUrl).searchParams, person });
      return backTo(startUrl, { code });
    },
    /** The person says no, or Google does. */
    refuse: (startUrl: string, error = 'access_denied', description?: string): string =>
      backTo(startUrl, { error, ...(description === undefined ? {} : { error_description: description }) }),
    /** Claims of the next ID tokens that take the place of the right ones. */
    lie(wrong: Readonly<Record<string, unknown>>): void {
      claims = wrong;
    },
    setDown(isDown: boolean): void {
      down = isDown;
    },
    /** The addresses the server called. */
    asked: asked as readonly string[],
  };
}
export type FakeGoogle = ReturnType<typeof createFakeGoogle>;
