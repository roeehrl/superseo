/** The pages of one item of the menu, over each of them: those of Settings, of Agents, of AI. */
import { screenName } from '@superseo/i18n';
import { Tabs, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { addressOf } from '../define/address.ts';
import type { ScreenInfo } from '../define/app.ts';
import { useFrameWords } from './words.ts';

export function RelatedTabs({
  screens,
  current,
}: {
  screens: readonly ScreenInfo[];
  current: ScreenInfo | null;
}) {
  const { t, locale } = useFrameWords();
  const { colors } = useTheme();
  const [first] = screens;
  if (first === undefined || current === null) return null;
  const nameOf = (screen: ScreenInfo) => screenName(locale, screen.name as never);
  const label = first.name === 'AdminAI' ? t('shell.menu.ai') : nameOf(first);
  return (
    <View style={{ backgroundColor: colors.chart }}>
      <Tabs
        label={t('shell.nav.related', { screen: label })}
        current={current.name}
        items={screens.map((screen) => ({
          key: screen.name,
          label: nameOf(screen),
          href: addressOf(screen),
          anchor: `related-${screen.name}`,
        }))}
      />
    </View>
  );
}
