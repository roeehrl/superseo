import { View } from 'react-native';
import { SpinnerView } from '#platform/Spinner.tsx';
import { useStill, useTheme } from '../theme/ThemeProvider.tsx';

export interface SpinnerProps {
  size?: number;
  color?: string;
  /** Announced only when standalone; omit inside a busy button or labeled status region. */
  label?: string;
}

/** A rotating ring for work in flight. Respects reduced motion and theme colours. */
export function Spinner({ size = 14, color, label }: SpinnerProps) {
  const { colors } = useTheme();
  const still = useStill();
  const drawn = <SpinnerView size={size} color={color ?? colors.ink2} still={still} />;
  const box = {
    width: size,
    height: size,
    flexShrink: 0,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  if (label === undefined) {
    return (
      <View aria-hidden style={box}>
        {drawn}
      </View>
    );
  }
  return (
    <View role="status" aria-label={label} aria-busy style={box}>
      {drawn}
    </View>
  );
}
