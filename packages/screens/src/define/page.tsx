/** One screen at its address: who may open it, its code, its parameters and its name. Chapter 18a sections 4 and 5. */

import { createTranslator } from '@superseo/i18n';
import { Button, Heading, Note, Stack, Text, useTheme, Waiting } from '@superseo/ui';
import {
  Component,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { View } from 'react-native';
import { FaultNote } from '../answer/refusal.tsx';
import { useReadOperation } from '../data/read.ts';
import { roleReaches } from '../data/use-act.ts';
import { ownerOf } from '../session/session.ts';
import { useIsPhoneFrame } from '../shell/page-frame.tsx';
import { readParams } from './address.ts';
import { type AppDefinition, type ScreenInfo, screenOf } from './app.ts';
import type { ScreenDefinition } from './define-screen.ts';
import { useRecordElsewhere } from './elsewhere.ts';
import { useEngine } from './engine.ts';
import { PageContext } from './page-context.ts';
import { usePlace } from './place.tsx';
import { useStore } from './store.ts';

/** What the router of the app puts beside a screen, to ask before the browser goes back. A test has none. */
export const GuardContext = createContext<ComponentType | null>(null);

/** Set by a frame that already renders a `main` landmark around the page. */
export const InsideMainContext = createContext(false);

/** A page of the engine's own: one sentence, and what to do. */
function PlainPage({ title, children }: { title: string; children: ReactNode }) {
  // The head of the phone's frame has the title of the page already.
  const isInFrame = useIsPhoneFrame();
  const insideMain = useContext(InsideMainContext);
  return (
    <View {...(insideMain ? {} : { role: 'main' })} style={{ flex: 1, padding: 24, maxWidth: 640 }}>
      <Stack>
        <Heading level={isInFrame ? 2 : 1}>{title}</Heading>
        {children}
      </Stack>
    </View>
  );
}

const Opening = () => {
  const { words } = useEngine();
  return (
    <View style={{ padding: 24 }}>
      <Waiting label={words('page.opening')} />
    </View>
  );
};

/* The code of a screen and its words, read once for each app. */

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly definition: ScreenDefinition }
  | { readonly state: 'failed' };
const loaded = new WeakMap<AppDefinition, Map<string, ScreenDefinition>>();

function useDefinition(name: string): Loaded & { readonly retry: () => void } {
  const { app, locale, platform } = useEngine();
  const held = loaded.get(app) ?? new Map<string, ScreenDefinition>();
  loaded.set(app, held);
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [, setDrawn] = useState(0);
  const loader = app.registry[name];
  useEffect(() => {
    if (loader === undefined || held.has(name)) return;
    let isHere = true;
    setFailed(null);
    Promise.all([loader(), app.words.load(locale.key, name)]).then(
      ([module]) => {
        held.set(name, module.default);
        if (isHere) setDrawn((count) => count + 1);
      },
      () => {
        if (isHere) setFailed(name);
      },
    );
    return () => {
      isHere = false;
    };
  }, [app, loader, held, locale.key, name, tries]);
  const definition = held.get(name);
  const retry = () => {
    // An update of the app takes the old files away, and only the page itself names the new ones.
    platform.outside.reload();
    setTries((count) => count + 1);
  };
  if (definition !== undefined) return { state: 'ready', definition, retry };
  return { state: failed === name ? 'failed' : 'loading', retry };
}

/** A fault in the code of one screen leaves the frame and the way out of it. */
class Boundary extends Component<{
  page: string;
  children: ReactNode;
  fallback: (again: () => void) => ReactNode;
}> {
  override state: { failed: string | null } = { failed: null };

  static getDerivedStateFromError(): { failed: string } {
    return { failed: '' };
  }

  override componentDidUpdate(before: { page: string }): void {
    if (before.page !== this.props.page && this.state.failed !== null) this.setState({ failed: null });
  }

  override render(): ReactNode {
    if (this.state.failed === null) return this.props.children;
    return this.props.fallback(() => this.setState({ failed: null }));
  }
}

function BrokenPage({ retry }: { retry: () => void }) {
  const { words } = useEngine();
  return (
    <PlainPage title={words('fault.screen')}>
      <Button label={words('fault.retry')} onPress={retry} />
    </PlainPage>
  );
}

interface Colleague {
  readonly name: string;
  readonly role: string;
}
const isColleague = (row: unknown): row is Colleague =>
  typeof row === 'object' && row !== null && 'name' in row && typeof row.name === 'string' && 'role' in row;

/** The screen's name, the role it needs, and who in the organization can change that (18a section 5). */
function RolePage({ screen, title, role }: { screen: ScreenInfo; title: string; role: string }) {
  const { app, words, go } = useEngine();
  const read = useReadOperation('member.list', app.server === 'main' ? {} : null, {
    events: [],
  });
  const rows: readonly unknown[] =
    read.state === 'ready' ? ((read.data as { items?: readonly unknown[] }).items ?? []) : [];
  const names = rows
    .filter(isColleague)
    .filter((one) => one.role === 'admin' || one.role === 'owner')
    .map((one) => one.name);
  return (
    <PlainPage title={title}>
      <Text>{words('refused.role_title')}</Text>
      <Text>
        {words('refused.role_about', {
          screen: title,
          role: words.role(screen.role),
          mine: words.role(role),
        })}
      </Text>
      {names.length === 0 ? null : (
        <Text>{words('refused.role_who', { names: words.format.list(names) })}</Text>
      )}
      <Button label={words('page.home')} onPress={() => go(app.home)} />
    </PlainPage>
  );
}

/** A development build says plainly what it lacks. A release has every screen, or it is not made. */
function UnbuiltPage({ name }: { name: string }) {
  const { app, words, go } = useEngine();
  return (
    <PlainPage title={words('page.unbuilt')}>
      <Text>{words('page.unbuilt_about', { screen: name })}</Text>
      <Button label={words('page.home')} onPress={() => go(app.home)} />
    </PlainPage>
  );
}

function Open({ screen, definition }: { screen: ScreenInfo; definition: ScreenDefinition }) {
  const engine = useEngine();
  const { words, locale, session, platform } = engine;
  const { raw } = usePlace();
  const { params, wrong } = useMemo(() => readParams(screen, raw), [screen, raw]);
  const t = useMemo(() => createTranslator(locale.key), [locale.key]);
  const title = definition.title(t, { params });
  const now = useStore(session);
  const role = now.state === 'signed_in' ? now.person.role : null;
  const isOpen = screen.role === 'anyone' || roleReaches(engine.app.server, role, screen.role);
  useRecordElsewhere(screen, raw);

  useEffect(() => {
    engine.title.set(title);
    platform.outside.setTitle(title);
  }, [engine, platform, title]);

  const Screen = isOpen ? definition.Component : definition.Below;
  if (Screen === undefined) return <RolePage screen={screen} title={title} role={role ?? ''} />;
  return (
    <>
      {wrong.length === 0 ? null : (
        <Note
          state="watch"
          title={words('page.wrong_params', { names: words.format.list(wrong) })}
          told
          anchor="wrong-params"
        />
      )}
      <Screen params={params} />
    </>
  );
}

/** The record that is open is part of what the page is. Its filters are not. */
const pageOf = (address: string) => address.split('?')[0] ?? '';

export function Page({ name }: { name: string }) {
  const engine = useEngine();
  const { app, session, platform, words } = engine;
  const now = useStore(session);
  const place = usePlace();
  const screen = screenOf(app, name);
  if (screen === undefined) throw new Error(`There is no screen ${name}`);
  const found = useDefinition(name);
  const Guard = useContext(GuardContext);
  const path = pageOf(place.address);

  /** Nothing that a person typed or opened as somebody stays for somebody else, or in another organization. */
  const whose = now.state === 'signed_in' && screen.role !== 'anyone' ? ownerOf(now.person) : '';

  const isForAnyone = screen.role === 'anyone';
  const person = now.state === 'signed_in' ? now.person : null;
  /** The admin app has no organizations. In the main app a person without one waits for an invitation. */
  const hasPlace = person !== null && (app.server === 'admin' || person.org_id !== null);
  const { raw } = place;
  const isAgain = raw.fresh !== undefined && raw.fresh !== 'false';

  // Out, or on: to the sign-in page without a session, and past it with one.
  const isStranger = !isForAnyone && (now.state === 'signed_out' || (person !== null && !hasPlace));
  const isExpected = name === 'SignIn' && hasPlace && !isAgain;
  const next = typeof raw.next === 'string' ? engine.inside(raw.next) : null;
  const onwards = next === null || pageOf(next) === '/sign-in' ? app.home : next;
  useEffect(() => {
    if (isStranger) engine.signIn({ fresh: false });
    else if (isExpected) engine.router.replace(onwards);
  }, [engine, isStranger, isExpected, onwards]);

  const isReady = found.state === 'ready' && !isStranger && !isExpected;
  useEffect(() => {
    if (!isReady) return;
    if (!engine.isFirstPage()) platform.outside.focusTitle();
    void session.noteScreen(name);
  }, [engine, platform, session, name, path, isReady]);

  const value = useMemo(() => ({ screen, keep: screen.shell === 'phone' }), [screen]);

  if (isStranger || isExpected) return <Opening />;
  if (!isForAnyone) {
    if (now.state === 'starting') return <Opening />;
    if (now.state === 'unreachable')
      return (
        <PlainPage title={words('fault.title')}>
          <FaultNote fault={now.fault} onRetry={() => void session.start()} />
        </PlainPage>
      );
  }
  if (app.registry[name] === undefined) return <UnbuiltPage name={name} />;
  if (found.state === 'loading') return <Opening />;
  if (found.state === 'failed') return <BrokenPage retry={found.retry} />;
  return (
    <PageContext value={value}>
      {Guard === null ? null : <Guard />}
      <Boundary page={`${name} ${path} ${whose}`} fallback={(again) => <BrokenPage retry={again} />}>
        <Open key={`${name} ${whose}`} screen={screen} definition={found.definition} />
      </Boundary>
    </PageContext>
  );
}

/** The screen of a route file: the wide one, or the phone's own where the window is as narrow as a phone. */
export function Resolve({ wide, phone }: { wide?: string; phone?: string }) {
  const { width } = useTheme();
  const name = width === 'phone' ? (phone ?? wide) : (wide ?? phone);
  if (name === undefined) throw new Error('A route names no screen');
  return <Page name={name} />;
}

/** `/` opens the start page. */
export function Home() {
  const engine = useEngine();
  useEffect(() => engine.router.replace(engine.app.home), [engine]);
  return <Opening />;
}
