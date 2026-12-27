import type { DimensionValue } from 'react-native';
import { View } from 'react-native';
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
  return (
    <View role="status" aria-label={label} aria-busy style={{ gap: 12, padding: 16 }}>
      {Array.from({ length: lines }, (_, place) => (
        <Skeleton key={place} width={place % 3 === 0 ? '60%' : place % 3 === 1 ? '90%' : '75%'} />
      ))}
    </View>
  );
}
