import { useCallback, useMemo } from 'react';
import { useReadOperation } from '../data/read.ts';
import { useActOperation } from '../data/use-act.ts';
import { type Engine, useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import type { DataOf } from '../define/types.ts';
import type { GoogleBack } from '../platform/types.ts';
import type { AuthAnswer, Invitation, Person, SentLink, SessionState } from './session.ts';

export const useSession = (): SessionState => useStore(useEngine().session);

/** The person who is signed in. A screen that needs a session is not drawn without one. */
export function usePerson(): Person {
  const session = useSession();
  if (session.state !== 'signed_in') throw new Error('Nobody is signed in');
  return session.person;
}

/**
 * Where a sign-in leads: a page of the app, or the page of the API on which a coding agent is allowed. Any other
 * address is not followed, whoever wrote it.
 */
function openAfter(engine: Engine, address: string | null): void {
  const { app, config, platform } = engine;
  const inside = address === null ? null : engine.inside(address);
  const isOfApi = address !== null && URL.canParse(address) && new URL(address).origin === config.apiOrigin;
  if (inside !== null && !inside.startsWith('/sign-in')) engine.go(inside, { replace: true });
  else if (isOfApi && platform.signInWay.kind === 'browser') platform.signInWay.leaveFor(address);
  else engine.go(app.home, { replace: true });
}

export interface SignInActs {
  /** `browser` leaves this page. `phone` answers here. */
  readonly kind: 'browser' | 'phone';
  /**
   * With Google. In a browser the page goes, and comes back with a session at `next`, or here with `error`. On a phone
   * the answer is here: null when all went well or the person closed the window.
   */
  google(next: string | null): Promise<AuthAnswer<null> | Extract<GoogleBack, { error: string }> | null>;
  sendLink(email: string, next: string | null): Promise<AuthAnswer<SentLink>>;
  /** Completes a link of an email, after the click that the page asks for, and opens what it led to. */
  finishLink(token: string, next: string | null): Promise<AuthAnswer<null>>;
  readInvitation(token: string): Promise<AuthAnswer<Invitation>>;
  acceptInvitation(token: string): Promise<AuthAnswer<null>>;
  /** To `next`, or to the start. */
  openAfter(address: string | null): void;
}

const done = { status: 'ok', data: null } as const;

export function useSignIn(): SignInActs {
  const engine = useEngine();
  return useMemo(() => {
    const { session, platform, config } = engine;
    const way = platform.signInWay;
    return {
      kind: way.kind,
      async google(next) {
        if (way.kind === 'browser') {
          const answer = await session.googleAddress(next);
          if (answer.status === 'refused') return answer;
          way.leaveFor(answer.data.url);
          return null;
        }
        const back = await way.withGoogle(config.apiOrigin);
        if (back === null || 'error' in back) return back;
        const answer = await session.finishGoogle(back);
        if (answer.status === 'refused') return answer;
        openAfter(engine, next);
        return null;
      },
      sendLink: session.sendLink,
      async finishLink(token, next) {
        const answer = await session.finishLink(token, next);
        if (answer.status === 'refused') return answer;
        openAfter(engine, answer.data.open ?? next);
        return done;
      },
      readInvitation: session.readInvitation,
      async acceptInvitation(token) {
        const answer = await session.acceptInvitation(token);
        if (answer.status === 'refused') return answer;
        openAfter(engine, answer.data.open);
        return done;
      },
      openAfter: (address) => openAfter(engine, address),
    };
  }, [engine]);
}

/**
 * To another organization of the person. It opens the start page there, and says where they are now (18a sections 1
 * and 4). What was read of the first is gone, also from a phone, and so is every agent's link to this tab.
 */
export function useSwitchOrganization(): (orgId: string) => Promise<AuthAnswer<null>> {
  const engine = useEngine();
  return useCallback(
    async (orgId) => {
      const { session, said, words, app } = engine;
      const answer = await session.switchOrganization(orgId);
      if (answer.status === 'refused') return answer;
      engine.go(app.home, { replace: true });
      const now = session.get();
      const name =
        now.state === 'signed_in'
          ? now.person.organizations.find(({ org_id }) => org_id === now.person.org_id)?.org_name
          : undefined;
      if (name !== undefined) said.set(words('page.switched', { organization: name }));
      return answer;
    },
    [engine],
  );
}

export function useSignOut(): (options?: { readonly everywhere?: boolean }) => Promise<AuthAnswer<null>> {
  const engine = useEngine();
  return useCallback(
    async ({ everywhere = false } = {}) => {
      const answer = await engine.session.signOut(everywhere);
      if (answer.status === 'ok') engine.router.replace('/sign-in');
      return answer;
    },
    [engine],
  );
}

type Preferences = DataOf<'main', 'gui.prefs_get'>;

/** The person's own settings in this app: mode, theme and how much an agent shows. They are never in an address. */
export function usePreferences() {
  const engine = useEngine();
  const session = useSession();
  const read = useReadOperation('gui.prefs_get', session.state === 'signed_in' ? {} : null, { events: [] });
  const act = useActOperation('gui.prefs_set', {
    refresh: ['gui.prefs_get'],
    shows: (change: Partial<Preferences>) => [
      { operation: 'gui.prefs_get', change: (now: Preferences) => ({ ...now, ...change }) },
    ],
  } as never);
  const held = read.state === 'ready' ? (read.data as Partial<Preferences>) : null;
  return {
    /** Simple until the person chose Power. */
    mode: held?.mode ?? 'simple',
    /** The admin app is always on the night chart (17 section 3). */
    scheme: engine.app.server === 'admin' ? ('night' as const) : (held?.theme ?? ('system' as const)),
    showing_level: held?.showing_level ?? null,
    set: (change: Partial<Preferences>) => act.act(change),
    act,
  };
}
