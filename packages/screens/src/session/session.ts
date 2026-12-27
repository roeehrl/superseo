/**
 * The session of the person: who is signed in, in which organization, and until when a sensitive act needs no new
 * sign-in. Chapter 24 sections 4 and 5, over the routes under `/auth`. A browser holds the session in a cookie that
 * no script reads. A phone holds it in the store of the system for secrets, and sends it as a bearer.
 */
import { ApiFault } from '@superseo/api-client';
import type { Answer, Clock, Refusal } from '@superseo/api-contract/primitives';
import { createStore, type Store } from '../define/store.ts';
import type { Server } from '../define/types.ts';
import type { GoogleBack, KeptStore, SecretStore, TabStore } from '../platform/types.ts';

export interface Organization {
  readonly org_id: string;
  readonly org_name: string;
  readonly membership_id: string;
  readonly role: string;
}

/** What `GET /auth/session` answers. */
export interface Person {
  readonly person: { readonly identity_id: string; readonly name: string };
  readonly session_id: string;
  readonly role: string | null;
  /** Null in the admin app, and for a person who belongs to no organization. */
  readonly org_id: string | null;
  readonly organizations: readonly Organization[];
  readonly signed_in_at: string;
  readonly fresh_until: string;
  readonly view_as: { readonly id: string; readonly may_write: boolean } | null;
}

export type SessionState =
  | { readonly state: 'starting' }
  /** `why`: what the server said when it ended. Null where the person was never signed in, or left. */
  | { readonly state: 'signed_out'; readonly why: string | null }
  /** Nobody can say whether there is a session: the server was not reached. */
  | { readonly state: 'unreachable'; readonly fault: ApiFault }
  /** `is_kept`: a phone that opened with no connection shows who was signed in last. */
  | { readonly state: 'signed_in'; readonly person: Person; readonly is_kept: boolean };

export interface SentLink {
  readonly email: string;
  readonly sent_at: string;
  readonly send_again_at: string;
  readonly expires_at: string;
}

export interface Invitation {
  readonly org_name: string;
  readonly email: string;
  readonly role: string;
  readonly state: string;
  readonly expires_at: string;
}

/** A refusal that the page shows, or what was asked for. */
export type AuthAnswer<Data> =
  { readonly status: 'ok'; readonly data: Data } | { readonly status: 'refused'; readonly refusal: Refusal };

export interface SessionOptions {
  readonly server: Server;
  readonly apiOrigin: string;
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly tab: TabStore;
  readonly secrets: SecretStore | null;
  readonly kept: KeptStore | null;
  readonly deviceName: string;
}

export interface Session extends Store<SessionState> {
  /** Reads who is signed in. A phone with no connection takes the last answer that it kept. */
  start(): Promise<void>;
  /** For the client of the API. Undefined in a browser. */
  readonly bearer: (() => string | null) | undefined;
  /** Whether a sensitive act needs no new sign-in now. */
  isFresh(): boolean;
  /** The server said that the session is over. */
  ended(why: string | null): Promise<void>;
  /** Where the browser goes to sign in with Google, on the way to `next`. */
  googleAddress(next: string | null): Promise<AuthAnswer<{ url: string }>>;
  /** The second half on a phone. */
  finishGoogle(back: Extract<GoogleBack, { code: string }>): Promise<AuthAnswer<null>>;
  sendLink(email: string, next: string | null): Promise<AuthAnswer<SentLink>>;
  /** Null where the link names nothing to open: a phone has its own way on. */
  finishLink(token: string, next: string | null): Promise<AuthAnswer<{ open: string | null }>>;
  readInvitation(token: string): Promise<AuthAnswer<Invitation>>;
  acceptInvitation(token: string): Promise<AuthAnswer<{ open: string }>>;
  switchOrganization(orgId: string): Promise<AuthAnswer<null>>;
  signOut(everywhere: boolean): Promise<AuthAnswer<null>>;
  /** What has to happen while the session still holds, such as taking this device off the list for push. */
  beforeSignOut(work: () => Promise<void>): () => void;
  /** Called when nothing that was read may be shown any more: another person, or another organization. */
  onOtherOwner(work: () => void): () => void;
  /** The "View as" session that the admin app has open, which every call then names. */
  readonly viewAs: { get(): string | null; set(id: string | null): void };
  /** Writes down which screen "View as" showed (chapter 24 section 12). */
  noteScreen(screen: string): Promise<void>;
}

const viewAsName = 'view_as';
const keptName = 'session';

export function createSession(options: SessionOptions): Session {
  const { server, apiOrigin, clock, tab, secrets, kept, deviceName } = options;
  const store = createStore<SessionState>({ state: 'starting' });
  const leaving = new Set<() => Promise<void>>();
  const forgetting = new Set<() => void>();
  let token: string | null = null;

  async function ask<Data>(method: 'GET' | 'POST', path: string, body?: object): Promise<AuthAnswer<Data>> {
    const headers: Record<string, string> = { accept: 'application/json', 'x-superseo-app': '1' };
    if (token !== null) headers.authorization = `Bearer ${token}`;
    const support = tab.get(viewAsName);
    if (support !== null) headers['x-superseo-support-session'] = support;
    if (method === 'POST') headers['content-type'] = 'application/json';
    let response: Response;
    try {
      response = await options.fetch(`${apiOrigin}/auth/${path}`, {
        method,
        headers,
        credentials: secrets === null ? 'include' : 'omit',
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
      });
    } catch (error) {
      throw new ApiFault(`auth/${path}`, null, null, error);
    }
    const answer = (await response.json().catch(() => null)) as Answer<Data> | null;
    if (answer?.status === 'ok' || answer?.status === 'refused') return answer;
    throw new ApiFault(`auth/${path}`, response.status, response.headers.get('x-request-id'));
  }

  async function forget(): Promise<void> {
    for (const work of [...forgetting]) work();
    await kept?.clear().catch(() => {});
  }

  /** One session after another: the last word of the server wins, and not the last to arrive. */
  let reading = 0;
  async function read(): Promise<void> {
    const mine = ++reading;
    const before = store.get();
    let answer: AuthAnswer<Person>;
    try {
      answer = await ask<Person>('GET', 'session');
    } catch (error) {
      if (!(error instanceof ApiFault)) throw error;
      if (mine !== reading || before.state === 'signed_in') return;
      const last = token === null ? null : await kept?.read(keptName).catch(() => null);
      if (last) store.set({ state: 'signed_in', person: JSON.parse(last) as Person, is_kept: true });
      else store.set({ state: 'unreachable', fault: error });
      return;
    }
    if (mine !== reading) return;
    if (answer.status === 'refused') return over(answer.refusal.next?.text ?? null, before);
    const { data: person } = answer;
    if (before.state === 'signed_in') {
      const { person: old } = before;
      const isOther = old.person.identity_id !== person.person.identity_id || old.org_id !== person.org_id;
      if (isOther) await forget();
    }
    await kept?.write(keptName, JSON.stringify(person)).catch(() => {});
    store.set({ state: 'signed_in', person, is_kept: false });
  }

  async function over(why: string | null, before: SessionState = store.get()): Promise<void> {
    reading += 1;
    token = null;
    tab.remove(viewAsName);
    await secrets?.clear('session').catch(() => {});
    await forget();
    store.set({ state: 'signed_out', why: before.state === 'signed_in' ? why : null });
  }

  /** A phone's session comes in the answer, and goes nowhere but into the store of the system. */
  async function opened(session: string): Promise<void> {
    await forget();
    token = session;
    await secrets?.write('session', session);
    await read();
  }

  const next = (to: string | null) => (to === null ? {} : { next: to });

  return {
    get: store.get,
    subscribe: store.subscribe,
    bearer: secrets === null ? undefined : () => token,

    async start() {
      if (secrets !== null) {
        token = await secrets.read('session').catch(() => null);
        if (token === null) return over(null);
      }
      await read();
    },

    isFresh() {
      const now = store.get();
      return now.state === 'signed_in' && new Date(now.person.fresh_until).getTime() > clock.now().getTime();
    },

    ended: (why) => over(why),

    googleAddress: (to) => ask('POST', 'google/start', next(to)),

    async finishGoogle({ code, verifier }) {
      const answer = await ask<{ session: string }>('POST', 'phone/exchange', {
        code,
        verifier,
        device_name: deviceName,
      });
      if (answer.status === 'refused') return answer;
      await opened(answer.data.session);
      return { status: 'ok', data: null };
    },

    async sendLink(email, to) {
      const answer = await ask<SentLink & { device_key?: string }>('POST', 'link', {
        email,
        ...next(to),
        ...(secrets === null ? {} : { client: 'phone' }),
      });
      if (answer.status === 'refused') return answer;
      const { device_key, ...sent } = answer.data;
      // What the cookie is to a browser: the link completes only where it was asked for.
      if (device_key !== undefined) await secrets?.write('link_key', device_key);
      return { status: 'ok', data: sent };
    },

    async finishLink(value, to) {
      const deviceKey = (await secrets?.read('link_key')) ?? null;
      const answer = await ask<{ open?: string; session?: string }>('POST', 'link/complete', {
        token: value,
        ...next(to),
        ...(secrets === null
          ? {}
          : {
              client: 'phone',
              device_name: deviceName,
              ...(deviceKey === null ? {} : { device_key: deviceKey }),
            }),
      });
      if (answer.status === 'refused') return answer;
      await secrets?.clear('link_key');
      if (answer.data.session !== undefined) await opened(answer.data.session);
      else await read();
      return { status: 'ok', data: { open: answer.data.open ?? null } };
    },

    readInvitation: (value) => ask('POST', 'invitation', { token: value }),

    async acceptInvitation(value) {
      const answer = await ask<{ open: string }>('POST', 'invitation/accept', { token: value });
      if (answer.status === 'ok') await read();
      return answer.status === 'ok' ? { status: 'ok', data: { open: answer.data.open } } : answer;
    },

    async switchOrganization(orgId) {
      const answer = await ask('POST', 'organization', { org_id: orgId });
      if (answer.status === 'refused') return answer;
      await forget();
      await read();
      return { status: 'ok', data: null };
    },

    async signOut(everywhere) {
      // Each may fail on its own. The person leaves all the same.
      await Promise.allSettled([...leaving].map((work) => work()));
      const answer = await ask('POST', 'sign-out', { everywhere });
      if (answer.status === 'refused') return answer;
      await over(null);
      store.set({ state: 'signed_out', why: null });
      return { status: 'ok', data: null };
    },

    beforeSignOut(work) {
      leaving.add(work);
      return () => leaving.delete(work);
    },

    onOtherOwner(work) {
      forgetting.add(work);
      return () => forgetting.delete(work);
    },

    viewAs: {
      get: () => tab.get(viewAsName),
      set(id) {
        if (server !== 'admin') throw new Error('"View as" belongs to the admin app');
        if (id === null) tab.remove(viewAsName);
        else tab.set(viewAsName, id);
        for (const work of [...forgetting]) work();
      },
    },

    async noteScreen(screen) {
      if (server === 'admin' && tab.get(viewAsName) !== null)
        await ask('POST', 'view-as/screen', { screen }).catch(() => {});
    },
  };
}
