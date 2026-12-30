/** The menu at the side: the mark, the organization, the ways of the menu, and who is signed in. */
import { menuGroupName, roleWord, screenName, staffRoleWord } from '@superseo/i18n';
import { Avatar, Eyebrow, Link, Logo, NavItem, productColor, Row, Tag, Text, useTheme } from '@superseo/ui';
import { ScrollView, View } from 'react-native';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { usePreferences, useSession } from '../session/use-session.ts';
import type { CountKey, MenuCounts } from './counts.ts';
import { type MenuEntry, menuOf } from './menu.ts';
import { OrganizationSwitch } from './organization.tsx';
import type { Product } from './products.ts';
import { useFrameWords } from './words.ts';

const countWords = {
  approvals: 'shell.count.approvals',
  inbox: 'shell.count.inbox',
  opportunities: 'shell.count.opportunities',
  insights: 'shell.count.insights',
  abuse: 'shell.count.abuse',
  knowledge: 'shell.count.knowledge',
} as const satisfies Record<CountKey, string>;

export interface SideMenuProps {
  screen: ScreenInfo | null;
  products: readonly Product[];
  product: string | null;
  counts: MenuCounts;
  /** The icons alone, in a window of middle width. */
  narrow: boolean;
  /** The person pressed an item: a menu that lies over the page closes. */
  onGone?: (() => void) | undefined;
}

export function SideMenu({ screen, products, product, counts, narrow, onGone }: SideMenuProps) {
  const { app } = useEngine();
  const { colors } = useTheme();
  const { t, locale } = useFrameWords();
  const { mode } = usePreferences();
  const parts = menuOf({ app, mode, screen, products, product });
  return (
    <View
      style={{
        width: narrow ? 60 : 228,
        flexShrink: 0,
        minHeight: 0,
        maxHeight: '100%',
        borderEndWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.chart,
      }}
    >
      <Head narrow={narrow} />
      <ScrollView
        style={{ flex: 1, minHeight: 0 }}
        contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 8 }}
      >
        <View role="navigation" aria-label={t('shell.nav.main')} style={{ gap: 0 }}>
          {parts.map(({ key, entries }) => (
            <View
              key={key}
              role="group"
              aria-label={menuGroupName(locale, key)}
              style={{ gap: 0, paddingTop: 4 }}
            >
              {narrow ? null : (
                <View aria-hidden style={{ paddingHorizontal: 8, paddingBottom: 2 }}>
                  <Eyebrow>{menuGroupName(locale, key)}</Eyebrow>
                </View>
              )}
              {entries.map((entry) => (
                <Item key={entry.key} entry={entry} counts={counts} narrow={narrow} onGone={onGone} />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <Person narrow={narrow} />
    </View>
  );
}

function Item({
  entry,
  counts,
  narrow,
  onGone,
}: {
  entry: MenuEntry;
  counts: MenuCounts;
  narrow: boolean;
  onGone: (() => void) | undefined;
}) {
  const { t, locale } = useFrameWords();
  const { key, address, isCurrent, icon, of, isHot } = entry;
  const label =
    of.kind === 'product'
      ? of.name
      : of.kind === 'word'
        ? t(of.word)
        : screenName(locale, of.screen as never);
  const count = entry.count === null ? undefined : counts.counts[entry.count];
  const has = count !== undefined && count.count > 0;
  return (
    <NavItem
      label={label}
      href={address}
      current={isCurrent}
      narrow={narrow}
      anchor={`menu-${key}`}
      {...(onGone === undefined ? {} : { onPress: onGone })}
      {...(icon === null ? {} : { icon })}
      {...(of.kind === 'product' ? { color: productColor(of.place) } : {})}
      {...(has && entry.count !== null
        ? {
            count: `${count.count}${count.isMore ? '+' : ''}`,
            countLabel: t(countWords[entry.count], { count: count.count }),
            hot: isHot,
          }
        : {})}
      {...(key === 'WeeklyReview' && counts.reviewWaits ? { dot: t('shell.count.review') } : {})}
    />
  );
}

function Head({ narrow }: { narrow: boolean }) {
  const { app } = useEngine();
  const { t } = useFrameWords();
  const isAdmin = app.server === 'admin';
  return (
    <View style={{ padding: narrow ? 8 : 8, gap: 4, alignItems: narrow ? 'center' : 'stretch' }}>
      <Row gap={8}>
        <Logo />
        {narrow ? null : (
          <Link href={app.home} quiet weight={600} lines={1}>
            {t('shell.name')}
          </Link>
        )}
        {isAdmin && !narrow ? <Tag look="ink">{t('shell.admin.tag')}</Tag> : null}
      </Row>
      {isAdmin ? (
        narrow ? (
          <Tag look="ink">{t('shell.admin.tag')}</Tag>
        ) : (
          <Text size="small" tone="dim">
            {t('shell.admin.platform')}
          </Text>
        )
      ) : (
        <OrganizationSwitch narrow={narrow} />
      )}
    </View>
  );
}

/** Who is signed in, and as what. The menu of the person is in the top bar. */
function Person({ narrow }: { narrow: boolean }) {
  const { app } = useEngine();
  const { colors } = useTheme();
  const { locale } = useFrameWords();
  const session = useSession();
  if (session.state !== 'signed_in') return null;
  const { person, role } = session.person;
  const as =
    role === null
      ? null
      : app.server === 'admin'
        ? staffRoleWord(locale, role as never)
        : roleWord(locale, role as never);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: narrow ? 'center' : 'flex-start',
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderTopWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Avatar name={person.name} size="small" beside={!narrow} />
      {narrow ? null : (
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text size="small" weight={600} lines={1}>
            {person.name}
          </Text>
          {as === null ? null : (
            <Text size="small" tone="faint" lines={1}>
              {as}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
