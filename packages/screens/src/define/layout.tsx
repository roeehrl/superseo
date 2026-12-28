/** What stands around every screen of an app: the engine, the theme, the frame, and the questions over the page. */
import { systemClock } from '@superseo/api-contract/primitives';
import { resolveLocale } from '@superseo/i18n';
import {
  AnchorProvider,
  type AnchorRegistry,
  Announce,
  Button,
  createAnchorRegistry,
  Modal,
  NavigateProvider,
  Note,
  Text,
  ThemeProvider,
  useTheme,
} from '@superseo/ui';
import { Slot } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { ConnectionNote } from '../answer/connection.tsx';
import { createWords } from '../answer/words.ts';
import { readConfig, thisPlatform } from '../platform/index.ts';
import { useNotices } from '../session/push.ts';
import { usePreferences } from '../session/use-session.ts';
import { screensAt } from './address.ts';
import type { AppDefinition, ScreenInfo } from './app.ts';
import { createEngine, type Engine, EngineContext, useEngine } from './engine.ts';
import { createExpoRouter, ExpoGuard, useExpoPlace, useTellPlace } from './expo-router.tsx';
import { GuardContext } from './page.tsx';
import { PlaceContext, usePlace } from './place.tsx';
import type { Place } from './router.ts';
import { useStore } from './store.ts';

/** The screen that the address opens at this width. Null at an address that no screen has. */
export function useOpenScreen(): ScreenInfo | null {
  const { app } = useEngine();
  const { pattern } = usePlace();
  const { width } = useTheme();
  const { wide, phone } = screensAt(app.screens, pattern);
  return (width === 'phone' ? (phone ?? wide) : (wide ?? phone)) ?? null;
}

/** "Leave without saving?" It stands over the page until the person says. */
function LeaveDialog() {
  const engine = useEngine();
  const { words } = engine;
  const leaving = useStore(engine.leaving);
  if (leaving === null) return null;
  return (
    <Modal
      open
      strict
      size="small"
      title={words('form.leave')}
      closeLabel={words('answer.close')}
      onClose={() => engine.leave(false)}
      anchor="leave"
      footer={
        <>
          <Button label={words('form.leave_no')} onPress={() => engine.leave(false)} />
          <Button label={words('form.leave_yes')} kind="danger" onPress={() => engine.leave(true)} />
        </>
      }
    >
      <Text>{words('form.leave_about')}</Text>
    </Modal>
  );
}

const saidFor = 8000;

/** One line over the page, for a few seconds. */
function Said() {
  const { said, clock } = useEngine();
  const text = useStore(said);
  useEffect(() => {
    if (text === null) return;
    const gone = new AbortController();
    void clock.wait(saidFor, gone.signal).then(
      () => said.set(null),
      () => {},
    );
    return () => gone.abort();
  }, [said, clock, text]);
  return <Announce>{text === null ? null : <Note title={text} anchor="said" />}</Announce>;
}

function Framed({ children }: { children: ReactNode }) {
  const { app } = useEngine();
  const screen = useOpenScreen();
  useNotices();
  const { Frame } = app;
  const inside = (
    <>
      <ConnectionNote />
      <Said />
      {children}
    </>
  );
  return (
    <>
      {Frame === null ? <View style={{ flex: 1 }}>{inside}</View> : <Frame screen={screen}>{inside}</Frame>}
      <LeaveDialog />
    </>
  );
}

interface Setting {
  /** Of a window. A test gives it, because its page has no size. */
  readonly width?: 'wide' | 'medium' | 'phone' | undefined;
  readonly still?: boolean | undefined;
  readonly anchors?: AnchorRegistry | undefined;
}

function Themed({ width, still, anchors: given, children }: Setting & { children: ReactNode }) {
  const engine = useEngine();
  const { scheme } = usePreferences();
  const [made] = useState(createAnchorRegistry);
  const anchors = given ?? made;
  const navigate = useCallback((href: string) => engine.go(engine.inside(href) ?? href), [engine]);
  return (
    <ThemeProvider
      scheme={scheme}
      direction={engine.locale.direction}
      language={engine.locale.tag}
      {...(width === undefined ? {} : { width })}
      {...(still === undefined ? {} : { still })}
    >
      <NavigateProvider navigate={navigate}>
        <AnchorProvider registry={anchors}>
          <Framed>{children}</Framed>
        </AnchorProvider>
      </NavigateProvider>
    </ThemeProvider>
  );
}

/** For the layout below, and for a test that brings an engine and a place of its own. */
export function EngineRoot({
  engine,
  place,
  children,
  ...setting
}: Setting & { engine: Engine; place: Place; children: ReactNode }) {
  return (
    <EngineContext value={engine}>
      <PlaceContext value={place}>
        <Themed {...setting}>{children}</Themed>
      </PlaceContext>
    </EngineContext>
  );
}

/** Of the group of routes that `generate` writes. It makes the one engine of the app. */
export function ScreensLayout({ app }: { app: AppDefinition }) {
  const place = useExpoPlace();
  const router = useMemo(createExpoRouter, []);
  useTellPlace(router, place);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [hasFailed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const platform = useMemo(thisPlatform, []);
  const locale = resolveLocale(...platform.device.locales);

  useEffect(() => {
    let made: Engine | null = null;
    let isHere = true;
    setFailed(false);
    readConfig().then(
      (config) => {
        if (!isHere) return;
        made = createEngine({
          app,
          config,
          platform,
          router,
          clock: systemClock,
          locale,
          newKey: () => globalThis.crypto.randomUUID(),
        });
        setEngine(made);
        void made.start();
      },
      () => {
        if (isHere) setFailed(true);
      },
    );
    return () => {
      isHere = false;
      made?.stop();
    };
  }, [app, platform, router, locale, tries]);

  if (engine !== null)
    return (
      <GuardContext value={ExpoGuard}>
        <EngineRoot engine={engine} place={place}>
          <Slot />
        </EngineRoot>
      </GuardContext>
    );
  if (!hasFailed) return null;
  const words = createWords(locale, platform.device.timeZone);
  return (
    <ThemeProvider scheme={app.server === 'admin' ? 'night' : 'system'}>
      <View role="main" style={{ padding: 24 }}>
        <Note
          state="foul"
          title={words('fault.config')}
          actions={<Button label={words('fault.retry')} onPress={() => setTries((count) => count + 1)} />}
        />
      </View>
    </ThemeProvider>
  );
}
