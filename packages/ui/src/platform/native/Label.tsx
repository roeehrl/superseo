import { Text } from 'react-native';
import type { LabelProps } from '../web/Label.tsx';

export const Label = ({ id, style, children }: LabelProps) => (
  <Text nativeID={id} style={style}>
    {children}
  </Text>
);
