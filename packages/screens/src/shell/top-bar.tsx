/** The bar over every page. Chapter 18a section 3, chapter 18b section 5.0 for the admin app. */
import { modeWord, screenName } from '@superseo/i18n';
import { Button, Chip, Crumbs, Dot, IconButton, InRow, Kbd, Row, Segments, useTheme } from '@superseo/ui';
import type { InfiniteData } from '@tanstack/react-query';
import { View } from 'react-native';
import { useCanShowCalls, useShowCall } from '../call/context.tsx';
import { CompanionButton } from '../companion/index.ts';
import type { Reading as HeldAnswer } from '../data/cache.ts';
import { useReadOperation } from '../data/read.ts';
import { addressOf } from '../define/address.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePlace } from '../define/place.tsx';
import { useStore } from '../define/store.ts';
import type { DataOf } from '../define/types.ts';
import { useNotLive } from '../live/index.ts';
import { useOpenPalette } from '../palette/context.tsx';
import type { ManifestEntry } from '../palette/search.ts';
import { setsPreference, usePreferences, useSession } from '../session/use-session.ts';
import { Bell } from './bell.tsx';
import { familyOf } from './menu.ts';
import { type CrumbPart, usePageCrumbs } from './page-frame.tsx';
import { PersonMenu } from './person-menu.tsx';
import { useMainRead } from './reads.ts';
import { useFrameWords } from './words.ts';

const searchKeys = '⌘K';

export interface TopBarProps {
  screen: ScreenInfo | null;
  /** The product that is open. */
  product: { readonly key: string; readonly name: string } | null;
}

export function TopBar({ screen, product }: TopBarProps) {
  const { app } = useEngine();
  const { colors, width } = useTheme();
  const { t } = useFrameWords();
  const notLive = useNotLive();
  const crumbs = useWay(screen, product);
  return (
    <View
      role="banner"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.chart,
      }}
    >
      <InRow>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Crumbs label={t('shell.nav.crumbs')} items={crumbs} />
        </View>
        {notLive === null ? null : (
          <Chip state="watch" anchor="not-live">
            {notLive}
          </Chip>
        )}
        <SearchButton isShort={width !== 'wide'} />
        <ShowPageCall screen={screen} />
        {app.server === 'main' ? (
          <View style={{ flexShrink: 0 }}>
            <ModeSwitch />
          </View>
        ) : null}
        <Working isShort={width !== 'wide'} />
        {app.server === 'main' ? <CompanionButton compact={width !== 'wide'} /> : null}
        <Bell />
        <PersonMenu />
      </InRow>
    </View>
  );
}

/** The organization, then what the page is part of, then the page. */
function useWay(screen: ScreenInfo | null, product: TopBarProps['product']): readonly CrumbPart[] {
  const engine = useEngine();
  const { app } = engine;
  const { t, locale } = useFrameWords();
  const session = useSession();
  const title = useStore(engine.title);
  const given = usePageCrumbs();
  const person = session.state === 'signed_in' ? session.person : null;
  const first =
    app.server === 'admin'
      ? t('shell.admin.platform')
      : (person?.organizations.find(({ org_id }) => org_id === person.org_id)?.org_name ?? t('shell.name'));
  const nameOf = (name: string) => screenName(locale, name as never);
  const partOf = (name: string): readonly CrumbPart[] => {
    const found = screenOf(app, name);
    if (found === undefined) return [];
    const needs = found.params.some((one) => one.in === 'path');
    if (!needs) return [{ label: nameOf(name), href: addressOf(found) }];
    const isOfProduct = found.addresses[0]?.startsWith('/p/[product]') === true;
    return isOfProduct && product !== null
      ? [{ label: nameOf(name), href: addressOf(found, { product: product.key }) }]
      : [];
  };
  const [own, ...above] = familyOf(app, screen);
  const overview = screenOf(app, 'ProductOverview');
  const middle: readonly CrumbPart[] = given ?? [
    ...(product === null || overview === undefined
      ? []
      : [{ label: product.name, href: addressOf(overview, { product: product.key }) }]),
    ...above.reverse().flatMap(partOf),
  ];
  const page = own === undefined ? title : title === '' ? nameOf(own) : title;
  return [{ label: first, href: app.home }, ...middle, ...(page === '' ? [] : [{ label: page }])];
}

function SearchButton({ isShort }: { isShort: boolean }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const open = useOpenPalette();
  if (open === null) return null;
  const label = t(app.server === 'admin' ? 'shell.top.search_admin' : 'shell.top.search');
  if (isShort) return <IconButton icon="search" label={label} anchor="search" onPress={open} />;
  return (
    <Row gap={6}>
      <Button label={label} icon="search" anchor="search" onPress={open} />
      <View aria-hidden>
        <Kbd>{searchKeys}</Kbd>
      </View>
    </Row>
  );
}

const modes = ['simple', 'power'] as const;
function ModeSwitch() {
  const { t, locale } = useFrameWords();
  const { mode, set } = usePreferences();
  return (
    <Segments
      label={t('shell.top.mode')}
      options={modes.map((value) => ({
        value,
        label: modeWord(locale, value),
        call: setsPreference({ mode: value }),
      }))}
      value={mode}
      onChange={(next) => set({ mode: next })}
      anchor="mode"
    />
  );
}

/** What the agents do, and why nothing runs where nothing does. An item that waits for a person is no stop. */
export function workOf(
  agents: DataOf<'main', 'agent.list'> | null,
  isPaused: boolean,
  isSpent: boolean,
):
  | { readonly state: 'working'; readonly count: number }
  | { readonly state: 'idle' | 'paused' | 'spent' }
  | null {
  if (isPaused) return { state: 'paused' };
  if (agents === null) return null;
  const count = agents.items.reduce(
    (sum, { runs, subagents }) =>
      sum +
      // An agent with two runs is one agent at work.
      (runs.some(({ state }) => state === 'running') ? 1 : 0) +
      subagents.filter(({ state }) => state === 'running').length,
    0,
  );
  if (count > 0) return { state: 'working', count };
  return { state: isSpent ? 'spent' : 'idle' };
}

function Working({ isShort }: { isShort: boolean }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const agents = useMainRead('agent.list', {}, { events: ['run.*', 'pause.*'] });
  const budget = useMainRead('budget.get', {}, { events: ['budget.*'] });
  const organization = useMainRead('org.get', {}, { events: ['pause.*'] });
  const held =
    organization.state === 'ready' &&
    (organization.data.pauses.agents.is_on ||
      organization.data.platform_stops.some(({ stops }) => stops === 'agents' || stops === 'everything'));
  const isSpent =
    budget.state === 'ready' &&
    budget.data.budgets.some(({ subject, state }) => subject === 'organization' && state === 'spent');
  const work = workOf(agents.state === 'ready' ? agents.data : null, held, isSpent);
  if (work === null) return null;
  const screen = screenOf(app, work.state === 'paused' || work.state === 'spent' ? 'Control' : 'Agents');
  if (screen === undefined) return null;
  const words =
    work.state === 'working'
      ? t('shell.top.agents_working', { count: work.count })
      : t(
          work.state === 'idle'
            ? 'shell.top.agents_idle'
            : work.state === 'paused'
              ? 'shell.top.agents_paused'
              : 'shell.top.budget_spent',
        );
  const look = work.state === 'working' ? 'sea' : work.state === 'idle' ? 'plain' : 'watch';
  const address = addressOf(screen);
  if (isShort) return <IconButton icon="bot" label={words} anchor="agents-working" href={address} />;
  return (
    <Row gap={0}>
      <Dot state={look} />
      <Button label={words} kind="ghost" size="small" anchor="agents-working" href={address} />
    </Row>
  );
}

/** What a question of the page was answered. Of a list that is read in pages, its first. */
function dataOf(held: unknown): unknown {
  const first =
    (held as InfiniteData<HeldAnswer> | undefined)?.pages?.[0] ?? (held as HeldAnswer | undefined);
  return first?.answer.status === 'ok' ? first.answer.data : undefined;
}

/** The call that this page reads with what it reads it with now. A part of Power mode (18b section 4.7). */
function ShowPageCall({ screen }: { screen: ScreenInfo | null }) {
  const engine = useEngine();
  const { app, cache } = engine;
  const { width } = useTheme();
  const { t } = useFrameWords();
  const show = useShowCall();
  const can = useCanShowCalls();
  const place = usePlace();
  const manifest = useReadOperation('gui.manifest', can ? {} : null, { events: [] });
  if (!can || show === null || screen === null) return null;
  const entries = (manifest.data as { screens?: readonly ManifestEntry[] } | null)?.screens;
  const operations = entries?.find(({ name }) => name === screen.name)?.operations ?? [];
  const reads = operations.filter((name) => app.operations[name]?.[0] === 'READ');
  function press(): void {
    const held = cache.queries
      .getQueryCache()
      .findAll({ type: 'active' })
      .map(({ queryKey, state }) => ({ operation: queryKey[2], input: queryKey[3], data: state.data }));
    // The first line that the page really asked, in the order of its manifest.
    const main = reads.flatMap((name) => held.filter(({ operation }) => operation === name))[0];
    if (main === undefined) {
      const [first] = reads;
      show?.(
        first === undefined
          ? { kind: 'address', control: engine.title.get(), address: place.address }
          : { kind: 'operation', control: null, operation: first, input: {} },
      );
      return;
    }
    show?.({
      kind: 'operation',
      control: null,
      operation: String(main.operation),
      input: main.input as Readonly<Record<string, unknown>>,
      data: dataOf(main.data),
    });
  }
  return width === 'wide' ? (
    // A button sets itself at the start of what it is in, and a row of its own is as high as it.
    <Row>
      <Button label={t('shell.top.show_call')} size="small" icon="code" anchor="show-call" onPress={press} />
    </Row>
  ) : (
    <IconButton icon="code" label={t('shell.top.show_call')} anchor="show-call" onPress={press} />
  );
}
