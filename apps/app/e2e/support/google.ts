/**
 * Google's page where a person picks an account, for a browser: a plain page with a link for each account. What
 * it answers with, and the ID token behind it, are those of the fake in @superseo/testing.
 */
import type {
  FakeGoogle,
  FakeGooglePerson,
} from '../../../../packages/testing/src/fakes/sign-in-provider.ts';
import { people, staff } from '../../../../packages/testing/src/world/index.ts';
import type { Site } from './edge.ts';

const text = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

export interface GooglePage {
  readonly site: Site;
  /** One more account on the page: a person that the sample world does not know. */
  add(person: FakeGooglePerson): void;
}

/** Everyone of the sample world has an account that Google runs for their own domain. */
const accounts = (): FakeGooglePerson[] =>
  [...Object.values(people), ...Object.values(staff)].map(({ name, email }) => ({
    sub: `google ${email}`,
    name,
    email,
    hd: email.split('@')[1] ?? '',
  }));

export function createGooglePage(google: Pick<FakeGoogle, 'approve' | 'refuse'>): GooglePage {
  const known = accounts();
  const page = (start: URL) => {
    const link = (path: string, words: string) => {
      const url = new URL(path, start.origin);
      url.searchParams.set('start', start.href);
      return `<li><a href="${text(url.pathname + url.search)}">${text(words)}</a></li>`;
    };
    const rows = known.map(({ email, name }) => link(`/pick/${email}`, `${name ?? ''} ${email}`));
    return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Choose an account</title>
<link rel="icon" href="data:,"><h1>Choose an account</h1><ul>${rows.join('')}${link('/cancel', 'Cancel')}</ul></html>`;
  };

  return {
    async site(request) {
      const url = new URL(request.url);
      const to = (address: string) => new Response(null, { status: 302, headers: { location: address } });
      if (url.pathname === '/o/oauth2/v2/auth') {
        return new Response(page(url), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      const start = url.searchParams.get('start') ?? '';
      if (url.pathname === '/cancel') return to(google.refuse(start));
      const person = known.find(({ email }) => url.pathname === `/pick/${email}`);
      return person === undefined
        ? new Response('No such page', { status: 404 })
        : to(google.approve(start, person));
    },
    add: (person) => void known.push(person),
  };
}
