import { ActivityIndicator } from 'react-native';
import type { SpinnerDisplayProps } from '../../state/spinner.ts';

/** The platform's own activity indicator on a phone. */
export function SpinnerView({ size, color, still }: SpinnerDisplayProps) {
  return <ActivityIndicator size={size <= 16 ? 'small' : 'large'} color={color} animating={!still} />;
}
