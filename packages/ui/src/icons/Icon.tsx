import Svg, { Path } from 'react-native-svg';
import { useDirection, useTheme } from '../theme/ThemeProvider.tsx';
import { type Tone, toneColor } from '../theme/tone.ts';
import { alongTheLine, type IconName, paths } from './paths.ts';

export interface IconProps {
  name: IconName;
  size?: 12 | 14 | 16 | 20 | 24 | 32;
  tone?: Tone;
  /** For a piece that draws on a ground of its own. */
  color?: string;
}

/** An icon is never alone: what it means is said by the words beside it, or by the label of its button. */
export function Icon({ name, size = 16, tone = 'ink', color }: IconProps) {
  const theme = useTheme();
  const turned = useDirection() === 'rtl' && alongTheLine.has(name);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      style={[{ flexShrink: 0 }, turned && { transform: [{ scaleX: -1 }] }]}
    >
      <Path
        d={paths[name]}
        fill="none"
        stroke={color ?? toneColor(theme.colors, tone)}
        strokeWidth={size === 32 ? 1.3 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
