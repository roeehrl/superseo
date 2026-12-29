import type { DimensionValue } from 'react-native';
import { View } from 'react-native';
import { Spinner } from '../state/Spinner.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';

/** A grey line where a word will be. It does not move. */
export function Skeleton({ width = '100%', height = 10 }: { width?: DimensionValue; height?: number }) {
  const { colors } = useTheme();
  return (
    <View
      aria-hidden
      style={{ width, height, borderRadius: 3, backgroundColor: colors.wash, maxWidth: '100%' }}
    />
  );
}

/** A part that waits for its first answer: lines of its shape, and the word for whoever does not see them. */
export function Waiting({ label, lines = 3 }: { label: string; lines?: number }) {
  const { colors } = useTheme();
  return (
    <View role="status" aria-label={label} aria-busy style={{ gap: 12, padding: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Spinner size={14} color={colors.ink2} />
        <Skeleton width="60%" />
      </View>
      {Array.from({ length: Math.max(0, lines - 1) }, (_, place) => (
        <Skeleton key={place} width={place % 2 === 0 ? '90%' : '75%'} />
      ))}
    </View>
  );
}
