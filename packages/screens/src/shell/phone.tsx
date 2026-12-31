/** The frame on a phone: a head with the title and Back, the page, and four tabs. Chapter 18b section 6.0. */
import { phoneTabName, screenName } from '@superseo/i18n';
import {
  IconButton,
  type IconName,
  PhoneHead,
  PhoneTabs,
  Row,
  Text,
  useInsets,
  useTheme,
} from '@superseo/ui';
import { Children, isValidElement, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { CompanionButton } from '../companion/index.ts';
import { type ScreenInfo, screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { InsideMainContext } from '../define/page.tsx';
import { useStore } from '../define/store.ts';
import { Bell } from './bell.tsx';
import type { MenuCounts } from './counts.ts';
import { KillLine } from './kill-line.tsx';
import { familyOf } from './menu.ts';
import { usePageHeadWords } from './page-frame.tsx';
import { PauseLine } from './pause-line.tsx';
import { PersonMenu } from './person-menu.tsx';
import { useFrameWords } from './words.ts';

const tabs = [
  { key: 'today', icon: 'home', address: '/today', screens: ['Main'] },
  { key: 'approvals', icon: 'approve', address: '/approvals', screens: ['Approvals'], count: 'approvals' },
  { key: 'inbox', icon: 'inbox', address: '/inbox', screens: ['Inbox'], count: 'inbox' },
  { key: 'status', icon: 'pulse', address: '/agents', screens: ['Agents'] },
] as const satisfies readonly {
  key: string;
  icon: IconName;
  address: string;
  screens: readonly string[];
  count?: 'approvals' | 'inbox';
}[];
/** Where a tab begins there is nothing to go back to. */
const starts = new Set<string>(tabs.map(({ address }) => address));

export interface PhoneShellProps {
  screen: ScreenInfo | null;
  /** The address that is open, as its pattern. */
  pattern: string;
  counts: MenuCounts;
  /** The product that is open. */
  product: { readonly id: string; readonly name: string } | null;
  /** The linked agent bar, kept visible when a linked desktop viewport narrows to phone width. */
  bar?: ReactNode;
  children: ReactNode;
}

function hasBell(node: ReactNode): boolean {
  if (!isValidElement<{ icon?: unknown; anchor?: unknown; children?: ReactNode }>(node)) return false;
  if (node.props.icon === 'bell' || node.props.anchor === 'bell') return true;
  return Children.toArray(node.props.children).some(hasBell);
}

export function PhoneShell({ screen, pattern, counts, product, bar, children }: PhoneShellProps) {
  const engine = useEngine();
  const { app } = engine;
  const { colors } = useTheme();
  const insets = useInsets();
  const { t, locale } = useFrameWords();
  const title = useStore(engine.title);
  const given = usePageHeadWords();
  const isOfPhone = screen?.shell === 'phone';
  const hasTabs = app.server === 'main' && screenOf(app, 'PhoneToday') !== undefined;
  const named = screen === null ? title : screenName(locale, screen.name as never);
  const back = starts.has(pattern)
    ? undefined
    : { label: t('shell.phone.back'), onPress: () => engine.back(app.home) };
  const trail = (
    <Row gap={4}>
      {given?.trail}
      {app.server === 'main' ? <CompanionButton compact /> : null}
      {hasBell(given?.trail) ? null : <Bell />}
      <PersonMenu />
    </Row>
  );
  const family = familyOf(app, screen);
  const current =
    tabs.find(
      ({ key, screens }) =>
        screen?.tab === key || family.some((one) => (screens as readonly string[]).includes(one)),
    )?.key ?? '';
  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.paper }}>
      {bar}
      {isOfPhone ? (
        <PhoneHead
          title={given?.title ?? (title === '' ? named : title)}
          {...(given?.sub === undefined ? {} : { sub: given.sub })}
          {...(back === undefined ? {} : { back })}
          trail={trail}
        />
      ) : (
        <PlainHead title={given?.title ?? named} back={back} trail={trail} />
      )}
      {app.server === 'main' ? <PauseLine product={product} /> : <KillLine />}
      <View role="main" style={{ flex: 1, minHeight: 0 }}>
        <InsideMainContext value={true}>
          {isOfPhone ? (
            children
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 16, paddingBottom: hasTabs ? 16 : 16 + insets.bottom }}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          )}
        </InsideMainContext>
      </View>
      {hasTabs ? (
        <PhoneTabs
          label={t('shell.nav.phone')}
          current={current}
          items={tabs.map(({ key, icon, address, ...tab }) => {
            const count = 'count' in tab ? counts.counts[tab.count] : undefined;
            return {
              key,
              icon,
              label: phoneTabName(locale, key),
              href: address,
              anchor: `phone-tab-${key}`,
              ...(count === undefined || count.count === 0 || !('count' in tab)
                ? {}
                : {
                    count: `${count.count}${count.isMore ? '+' : ''}`,
                    countLabel: t(`shell.count.${tab.count}`, { count: count.count }),
                  }),
            };
          })}
        />
      ) : null}
    </View>
  );
}

/** A page that has no layout of its own for a phone brings its own heading, so this head is no heading. */
function PlainHead({
  title,
  back,
  trail,
}: {
  title: string;
  back: { readonly label: string; readonly onPress: () => void } | undefined;
  trail: ReactNode;
}) {
  const { colors } = useTheme();
  const { top } = useInsets();
  return (
    <View
      role="banner"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 56 + top,
        paddingTop: top,
        paddingHorizontal: 12,
        borderBottomWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.chart,
      }}
    >
      {back === undefined ? null : (
        <Row>
          <IconButton icon="left" kind="ghost" label={back.label} onPress={back.onPress} />
        </Row>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text weight={600} lines={1}>
          {title}
        </Text>
      </View>
      {trail}
    </View>
  );
}
