/**
 * The session of the person: who is signed in, in which organization, and until when a sensitive act needs no new
 * sign-in. Chapter 24 sections 4 and 5, over the routes under `/auth`. A browser holds the session in a cookie that
 * no script reads. A phone holds it in the store of the system for secrets, and sends it as a bearer.
 */
import { ApiFault } from '@superseo/api-client';
import type { Answer, Clock, Refusal } from '@superseo/api-contract/primitives';
import { createStore, type Store } from '../define/store.ts';
import type { Server } from '../define/types.ts';
import { readKept } from '../platform/keep.ts';
import type { GoogleBack, KeptStore, SecretStore, TabStore, Tabs } from '../platform/types.ts';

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
  /** The server compares `organizationHeader` of each call with the organization of the session. */
  readonly checks_organization?: true | undefined;
}

/**
 * The organization that the page believes it is in. The session of a browser is one for all its tabs, so a switch in
 * one of them moves the calls of the others. A server that reads this header refuses such a call with `needs:
 * 'organization'`. It goes only to a server that says so in `checks_organization`: another one does not name the
 * header to the browser, which then sends nothing at all.
 */
export const organizationHeader = 'x-superseo-organization';

/** The tab believes that it is in another organization than the session. Nothing was done. */
export const isAboutOrganization = ({ needs }: Refusal): boolean => needs === 'organization';
/** "View as" lasts 30 minutes (chapter 24 section 12). The person of the platform is still signed in. */
export const isAboutViewAs = ({ reason, next }: Refusal): boolean =>
  reason === 'expired' && next?.screen === 'AdminSupport';

/** Whose the page is. Another one of these is another page, with nothing of the first in it. */
export const ownerOf = ({ person, org_id, view_as }: Person): string =>
  [person.identity_id, org_id ?? '', view_as?.id ?? ''].join(' ');

export type SessionState =
  /** Nobody has said yet who is signed in and where: at the start, and while the organization changes. */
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
  readonly tabs: Tabs;
  readonly secrets: SecretStore | null;
  readonly kept: KeptStore | null;
  readonly deviceName: string;
}

export interface Session extends Store<SessionState> {
  /** Reads who is signed in. A phone with no connection takes the last answer that it kept. */
  start(): Promise<void>;
  /** For the client of the API. Undefined in a browser. */
  readonly bearer: (() => string | null) | undefined;
  /** Whether a sensitive act needs no new sign-in now, by the clock of the server. */
  isFresh(): boolean;
  /** The person is on the way to sign in. What comes back is a new session, and says how the clocks differ. */
  goesToSignIn(): void;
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
  /**
   * From the moment that it is sent, nobody is shown as signed in until the server has said where. Throws the fault
   * when no answer came and the session is still where it was.
   */
  switchOrganization(orgId: string): Promise<AuthAnswer<null>>;
  /**
   * Which of the person's organizations holds a record that is not in this one. Null: none of them, and also when the
   * server does not say, for then the page is what it was: a record that is not there.
   */
  organizationOf(recordId: string): Promise<string | null>;
  /** `is_reached` false: a phone with no connection forgot its session, and the server has not heard of it. */
  signOut(everywhere: boolean): Promise<AuthAnswer<{ is_reached: boolean }>>;
  /** What this device undoes once the person has left, such as taking no push any more. */
  onSignedOut(work: () => Promise<void>): () => void;
  /** Called when nothing that was read may be shown any more: another person, or another organization. */
  onOtherOwner(work: () => void | Promise<void>): () => void;
  /** The "View as" session that the admin app has open, which every call then names. */
  readonly viewAs: {
    get(): string | null;
    /** Reads the session again under it, or without one. Nothing of before is on the page meanwhile. */
    set(id: string | null): Promise<void>;
    /** Its 30 minutes are over, and the person is themselves again. */
    onOver(work: (why: string | null) => void): () => void;
  };
  /** Writes down which screen "View as" showed (chapter 24 section 12). */
  noteScreen(screen: string): Promise<void>;
}

const viewAsName = 'view_as';
const keptName = 'session';
/** The session that the person had when they went to sign in. */
const fromName = 'signs_in_from';
const aheadName = 'server_ahead';

export function createSession(options: SessionOptions): Session {
  const { server, apiOrigin, clock, tab, tabs, secrets, kept, deviceName } = options;
  const store = createStore<SessionState>({ state: 'starting' });
  const leaving = new Set<() => Promise<void>>();
  const forgetting = new Set<() => void | Promise<void>>();
  const viewEnds = new Set<(why: string | null) => void>();
  let token: string | null = null;
  /** The clock of the server less the clock of this device, as the last sign-in on this device showed it. */
  let ahead = Number(tab.get(aheadName) ?? 0);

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

  /** One after another, so that what is forgotten is never written again behind it. */
  let writing: Promise<void> = Promise.resolve();
  function onKept(work: (store: KeptStore) => Promise<void>): Promise<void> {
    if (kept === null) return writing;
    writing = writing.then(() => work(kept)).catch(() => {});
    return writing;
  }

  async function forget(): Promise<void> {
    await Promise.allSettled([...forgetting].map(async (work) => work()));
    await onKept((all) => all.clear());
  }

  /** A sign-in just happened, so the two clocks are read at one moment. */
  function measure(person: Person, isNew: boolean): void {
    const from = tab.get(fromName);
    if (!isNew && (from === null || from === person.session_id)) return;
    tab.remove(fromName);
    ahead = new Date(person.signed_in_at).getTime() - clock.now().getTime();
    tab.set(aheadName, String(ahead));
    // Whoever comes back from Google is new to the other tabs.
    if (!isNew) tabs.tell();
  }

  /** One reading after another: the last word of the server wins, and not the last to arrive. */
  let reading = 0;
  async function read(isNew = false): Promise<void> {
    const mine = ++reading;
    let answer: AuthAnswer<Person>;
    try {
      answer = await ask<Person>('GET', 'session');
    } catch (error) {
      if (!(error instanceof ApiFault)) throw error;
      return notReached(mine, error);
    }
    if (mine !== reading) return;
    if (answer.status === 'refused') return refused(mine, answer.refusal);
    const { data: person } = answer;
    const before = store.get();
    const old = before.state === 'signed_in' ? before.person : ((await readKept(kept, keptName)) as Person);
    if (old !== null && ownerOf(old) !== ownerOf(person)) await forget();
    // The page reads again by itself. What the phone kept was read under the old role.
    else if (old !== null && old.role !== person.role) await onKept((all) => all.clear());
    if (mine !== reading) return;
    measure(person, isNew);
    const written = onKept((all) => all.write(keptName, JSON.stringify(person)));
    store.set({ state: 'signed_in', person, is_kept: false });
    await written;
  }

  async function notReached(mine: number, fault: ApiFault): Promise<void> {
    if (mine !== reading || store.get().state === 'signed_in') return;
    const last = token === null ? null : ((await readKept(kept, keptName)) as Person | null);
    if (mine !== reading) return;
    if (last === null) store.set({ state: 'unreachable', fault });
    else store.set({ state: 'signed_in', person: last, is_kept: true });
  }

  async function refused(mine: number, refusal: Refusal): Promise<void> {
    const why = refusal.next?.text ?? null;
    // Too many calls, or a server that is closed for now: neither says anything about the session.
    if (refusal.reason === 'limit' || refusal.reason === 'switch')
      return notReached(mine, new ApiFault('auth/session', refusal.reason === 'limit' ? 429 : 503, null));
    if (!isAboutViewAs(refusal) || tab.get(viewAsName) === null) return over(why);
    tab.remove(viewAsName);
    store.set({ state: 'starting' });
    await forget();
    await read();
    for (const work of [...viewEnds]) work(why);
  }

  async function over(why: string | null): Promise<void> {
    const wasIn = store.get().state === 'signed_in';
    reading += 1;
    token = null;
    tab.remove(viewAsName);
    await secrets?.clear('session').catch(() => {});
    await forget();
    store.set({ state: 'signed_out', why: wasIn ? why : null });
  }

  /** A phone's session comes in the answer, and goes nowhere but into the store of the system. */
  async function opened(session: string): Promise<void> {
    await forget();
    token = session;
    await secrets?.write('session', session);
    await read(true);
  }

  /** While it runs nobody can say where the session is, and what is asked of it meanwhile waits for the end. */
  let moving: Promise<unknown> | null = null;
  async function move<Result>(work: () => Promise<Result>): Promise<Result> {
    await moving;
    reading += 1;
    store.set({ state: 'starting' });
    const result = work();
    const end = result.then(
      () => {},
      () => {},
    );
    moving = end;
    try {
      return await result;
    } finally {
      if (moving === end) moving = null;
    }
  }

  const next = (to: string | null) => (to === null ? {} : { next: to });

  return {
    get: store.get,
    subscribe: store.subscribe,
    bearer: secrets === null ? undefined : () => token,

    async start() {
      if (moving !== null) return void (await moving);
      if (secrets !== null) {
        const since = reading;
        let held: string | null;
        try {
          held = await secrets.read('session');
        } catch (error) {
          // A store that does not open, as while the phone is locked, does not say that there is no session.
          if (token === null) {
            if (since === reading)
              store.set({ state: 'unreachable', fault: new ApiFault('auth/session', null, null, error) });
            return;
          }
          held = token;
        }
        if (since !== reading) return;
        token = held;
        if (token === null) return over(null);
      }
      await read();
    },

    isFresh() {
      const now = store.get();
      if (now.state !== 'signed_in') return false;
      return new Date(now.person.fresh_until).getTime() > clock.now().getTime() + ahead;
    },

    goesToSignIn() {
      const now = store.get();
      tab.set(fromName, now.state === 'signed_in' ? now.person.session_id : 'none');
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
      else await read(true);
      tabs.tell();
      return { status: 'ok', data: { open: answer.data.open ?? null } };
    },

    readInvitation: (value) => ask('POST', 'invitation', { token: value }),

    async acceptInvitation(value) {
      const answer = await ask<{ open: string }>('POST', 'invitation/accept', { token: value });
      if (answer.status === 'ok') await read();
      return answer.status === 'ok' ? { status: 'ok', data: { open: answer.data.open } } : answer;
    },

    switchOrganization(orgId) {
      const before = store.get();
      return move<AuthAnswer<null>>(async () => {
        let lost: unknown = null;
        try {
          const answer = await ask('POST', 'organization', { org_id: orgId });
          if (answer.status === 'refused') {
            store.set(before);
            return answer;
          }
        } catch (error) {
          // It may have been done all the same, and the session says so.
          lost = error;
        }
        await forget();
        tabs.tell();
        await read();
        const now = store.get();
        if (lost !== null && !(now.state === 'signed_in' && now.person.org_id === orgId)) throw lost;
        return { status: 'ok', data: null };
      });
    },

    async organizationOf(recordId) {
      const answer = await ask<{ org_id: string | null }>('POST', 'organization/of', { id: recordId }).catch(
        () => null,
      );
      const now = store.get();
      if (answer?.status !== 'ok' || now.state !== 'signed_in') return null;
      const { org_id: found } = answer.data;
      return now.person.organizations.some(({ org_id }) => org_id === found) ? found : null;
    },

    async signOut(everywhere) {
      let isReached = true;
      try {
        const answer = await ask('POST', 'sign-out', { everywhere });
        if (answer.status === 'refused') return answer;
      } catch (error) {
        // The cookie of a browser goes with the answer alone. A phone holds its session itself, and drops it.
        if (secrets === null || !(error instanceof ApiFault)) throw error;
        isReached = false;
      }
      // Each may fail on its own. The person has left all the same.
      await Promise.allSettled([...leaving].map((work) => work()));
      await over(null);
      tabs.tell();
      return { status: 'ok', data: { is_reached: isReached } };
    },

    onSignedOut(work) {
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
        return move(async () => {
          if (id === null) tab.remove(viewAsName);
          else tab.set(viewAsName, id);
          await forget();
          await read();
        });
      },
      onOver(work) {
        viewEnds.add(work);
        return () => viewEnds.delete(work);
      },
    },

    async noteScreen(screen) {
      if (server === 'admin' && tab.get(viewAsName) !== null)
        await ask('POST', 'view-as/screen', { screen }).catch(() => {});
    },
  };
}
