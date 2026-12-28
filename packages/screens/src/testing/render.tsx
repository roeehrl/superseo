/**
 * One screen, drawn as in its app, over an API that a test answers for. The apps get this typed by their own list,
 * from `src/screens/testing.generated.ts`:
 *
 *   const page = await renderScreen('Lessons', {
 *     person: 'member',
 *     answers: { 'lesson.list': ok({ items: [...], next_cursor: null }) },
 *   });
 *   await page.press('Retire the lesson');
 *   expect(page.api.callsOf('lesson.retire')).toMatchObject([{ input: { lesson_id }, confirm: false }]);
 */
import type { Locale } from '@superseo/i18n';
import { createTestClock, type TestClock } from '@superseo/testing/clock';
import { createTestIds } from '@superseo/testing/ids';
import { type AnchorRegistry, createAnchorRegistry } from '@superseo/ui';
import { notifyManager } from '@tanstack/react-query';
import { act, screen as page, type RenderResult, render } from '@testing-library/react';
import { type UserEvent, userEvent } from '@testing-library/user-event';
import { onTestFinished, vi } from 'vitest';
import { addressOf, type ParamValue } from '../define/address.ts';
import { type AppDefinition, screenOf } from '../define/app.ts';
import { createEngine, type Engine } from '../define/engine.ts';
import { EngineRoot } from '../define/layout.tsx';
import { Page } from '../define/page.tsx';
import { createMemoryRouter } from '../define/router.ts';
import { createStore, useStore } from '../define/store.ts';
import type { GivenParams, PageName, Server } from '../define/types.ts';
import type { Person } from '../session/session.ts';
import type { Answers } from './answers.ts';
import { type AuthAnswers, apiOrigin, createFakeApi, type FakeApi, type FakeHealth } from './api.ts';
import { personOf } from './people.ts';
import { createFakePlatform, type FakePlatform } from './platform.ts';

export interface RenderOptions<Of extends Server, Name extends PageName = PageName> {
  /** The parameters of the address. A screen with a record in its path needs them, or `address`. */
  readonly params?: GivenParams<Name> | undefined;
  /** The address as it stands, for one that no link of ours would make. */
  readonly address?: string | undefined;
  /** A role, or a whole person of `personOf`. Null: nobody is signed in. The owner without it. */
  readonly person?: string | Person | null | undefined;
  readonly answers?: Answers<Of> | undefined;
  readonly auth?: AuthAnswers | undefined;
  /** What the health route says. It answers `normal` without it, and `drawn.api.health` changes it. */
  readonly health?: FakeHealth | undefined;
  /** By the shell of the screen: `wide`, or `phone`. */
  readonly width?: 'wide' | 'medium' | 'phone' | undefined;
  /** As the app of a phone, and not a narrow browser: a bearer, the lock, and readings that are kept. */
  readonly onPhone?: boolean | undefined;
  /** What a page before this one left in the tab, or in the browser: a reload, or a second tab. */
  readonly tab?: Map<string, string> | undefined;
  readonly onDevice?: Map<string, string> | undefined;
  /** With the frame of the app around the screen. Without it a test is about the screen alone. */
  readonly framed?: boolean | undefined;
  /** The payment provider's public cancel address, as `/config.json` gives it. */
  readonly cancelUrl?: string | null | undefined;
  /** The locale of the rendered screen. Defaults to English. */
  readonly locale?: 'en' | 'pseudo' | undefined;
  /** Skip failing on unanswered fake API operations (for render-only sweep tests such as pseudo-locale). */
  readonly allowUnanswered?: boolean | undefined;
}

export interface Rendered<Of extends Server> extends RenderResult {
  readonly api: FakeApi<Of>;
  readonly engine: Engine;
  readonly platform: FakePlatform;
  readonly clock: TestClock;
  readonly user: UserEvent;
  readonly anchors: AnchorRegistry;
  /** Where the page is now. */
  address(): string;
  /** Presses a button, a link or a tab by its name. */
  press(name: string | RegExp): Promise<void>;
  /** Lets every call that is on its way be answered and drawn. */
  settle(): Promise<void>;
  /** Moves the clock, and lets what fell due be drawn. */
  pass(ms: number): Promise<void>;
  /** The window becomes as wide as this. */
  resize(width: 'wide' | 'medium' | 'phone'): Promise<void>;
  /** One event of the stream, and the reading that follows it. */
  event(name: string, record?: { kind: string; id: string } | null): Promise<void>;
}

// A screen draws in less than a second. On a machine that others use at the same time it can take many.
vi.setConfig({ testTimeout: 60_000 });

// By the event loop, which `settle` follows, and not by the time of the machine.
notifyManager.setScheduler((run) => void setImmediate(run));

/** Longer than the cache waits to join events. */
const joined = 300;

export async function renderPage<Of extends Server>(
  app: AppDefinition,
  name: string,
  options: RenderOptions<Of>,
): Promise<Rendered<Of>> {
  const screen = screenOf(app, name);
  if (screen === undefined) throw new Error(`There is no screen ${name}`);
  const { person = 'owner', onPhone = false, locale = 'en' } = options;
  const address =
    options.address ?? addressOf(screen, options.params as Readonly<Record<string, ParamValue | undefined>>);
  const width = createStore(options.width ?? (screen.shell === 'phone' || onPhone ? 'phone' : 'wide'));

  const api = createFakeApi<Of>({
    app,
    person: typeof person === 'string' ? personOf(app.server, person) : person,
    answers: options.answers,
    auth: options.auth,
    health: options.health,
  });
  const platform = createFakePlatform({
    fetch: api.fetch,
    phone: onPhone,
    tab: options.tab,
    onDevice: options.onDevice,
  });
  const clock = createTestClock();
  const ids = createTestIds();
  const router = createMemoryRouter(app.screens, address);
  const engine = createEngine({
    app: options.framed === true ? app : { ...app, Frame: null },
    config: { apiOrigin, webPushKey: null, cancelUrl: options.cancelUrl ?? null },
    platform,
    router,
    clock,
    locale: locale as Locale,
    newKey: ids.next,
    random: () => 0.5,
  });
  const anchors = createAnchorRegistry();
  const user = userEvent.setup();

  /** The screen that the address opens now: an act may have gone elsewhere, and the page then says where. */
  function Drawn() {
    const place = useStore(router.place);
    const wide = useStore(width);
    const isHere = screen?.addresses.includes(place.pattern) === true;
    return (
      <EngineRoot engine={engine} place={place} width={wide} still anchors={anchors}>
        {isHere ? <Page name={name} /> : null}
      </EngineRoot>
    );
  }

  /** Until no call is on its way, and then a few turns more: an answer is parsed and drawn in different ones. */
  const settle = () =>
    act(async () => {
      for (let quiet = 0; quiet < 8; quiet = api.isBusy ? 0 : quiet + 1)
        await new Promise<void>((resolve) => void setImmediate(() => resolve()));
    });

  async function pass(ms: number): Promise<void> {
    await settle();
    await act(() => clock.advance(ms));
    await settle();
  }

  // The first test of a file reads the code of the screen, which takes longer than a call to the fake API.
  await Promise.all([app.registry[name]?.(), app.words.load(locale, name)]);
  const drawn = render(<Drawn />);
  onTestFinished(() => {
    drawn.unmount();
    engine.stop();
    if (!options.allowUnanswered && api.problems.length > 0) throw new Error(api.problems.join('\n'));
  });
  await act(() => engine.start());
  await settle();

  return {
    ...drawn,
    api,
    engine,
    platform,
    clock,
    user,
    anchors,
    settle,
    address: () => router.place.get().address,
    async press(control) {
      const found = (['button', 'link', 'tab'] as const).flatMap((role) =>
        page.queryAllByRole(role, { name: control }),
      );
      const [one] = found;
      if (one === undefined || found.length > 1)
        throw new Error(`${found.length} controls are called ${String(control)}`);
      await user.click(one);
      await settle();
    },
    async resize(to) {
      await act(async () => width.set(to));
      await settle();
    },
    pass,
    async event(name, record) {
      api.stream.event(name, record);
      await pass(joined);
    },
  };
}
