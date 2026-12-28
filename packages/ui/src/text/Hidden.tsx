import type { ReactNode } from 'react';
import { Text as NativeText, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider.tsx';

const away = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  overflow: 'hidden',
} as const;

/** Said by a screen reader and not seen. */
export function Hidden({ children, id }: { children: string; id?: string }) {
  const { colors } = useTheme();
  return (
    <NativeText style={[away, { color: colors.ink }]} {...(id === undefined ? {} : { nativeID: id })}>
      {children}
    </NativeText>
  );
}

/**
 * Tells a screen reader what has just happened, such as the answer to an act or "3 new". It stands on the page
 * from the beginning and its words change.
 */
export function Announce({ children, now = false }: { children: ReactNode; now?: boolean }) {
  // It has to be there before it says something, and takes no room until then.
  const isSilent = children === null || children === undefined || children === false;
  return (
    <View
      role={now ? 'alert' : 'status'}
      aria-live={now ? 'assertive' : 'polite'}
      style={isSilent ? { position: 'absolute' } : null}
    >
      {children}
    </View>
  );
}
