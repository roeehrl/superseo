/**
 * The page at an address that no route has: the route `+not-found` of both apps. It stands outside the engine, so it
 * asks nobody who the reader is and says no more than that nothing is here.
 */
import { createTranslator, localeEntry, resolveLocale } from '@superseo/i18n';
import { Button, Heading, Row, Stack, ThemeProvider } from '@superseo/ui';
import { type Href, router } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { thisPlatform } from '../platform/index.ts';
import type { Server } from './types.ts';

export function NotFoundPage({ server }: { server: Server }) {
  const platform = useMemo(thisPlatform, []);
  const locale = resolveLocale(...platform.device.locales);
  const { direction, intl } = localeEntry(locale);
  const t = useMemo(() => createTranslator(locale), [locale]);
  const title = t('page.missing');
  useEffect(() => platform.outside.setTitle(title), [platform, title]);
  return (
    <ThemeProvider scheme={server === 'admin' ? 'night' : 'system'} direction={direction} language={intl}>
      <View role="main" style={{ flex: 1, padding: 24, maxWidth: 640 }}>
        <Stack>
          <Heading level={1}>{title}</Heading>
          <Row>
            {/* `/` leads each person to their own first page, or to the sign-in. */}
            <Button label={t('page.home')} onPress={() => router.replace('/' as Href)} />
          </Row>
        </Stack>
      </View>
    </ThemeProvider>
  );
}
