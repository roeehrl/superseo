import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider.tsx';

/** The mark: a chart's ring with a bearing. The name stands beside it. */
export function Logo({ size = 26 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 26 26" aria-hidden style={{ flexShrink: 0 }}>
      <Circle cx={13} cy={13} r={11.25} fill="none" stroke={colors.ink} strokeWidth={1.5} />
      <Path
        d="M13 1.75v3.5M13 20.75v3.5M1.75 13h3.5M20.75 13h3.5"
        fill="none"
        stroke={colors.ink}
        strokeWidth={1.5}
        strokeLinecap="round"
      />
      <Path d="M13 13 18.6 7.4" fill="none" stroke={colors.magenta} strokeWidth={2} strokeLinecap="round" />
      <Circle cx={18.6} cy={7.4} r={2.8} fill={colors.magenta} />
      <Circle cx={13} cy={13} r={1.6} fill={colors.ink} />
    </Svg>
  );
}
