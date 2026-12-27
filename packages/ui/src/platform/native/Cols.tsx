import { Children, useState } from 'react';
import { View } from 'react-native';
import type { PlatformColsProps } from '../web/Cols.tsx';

/** A phone has no grid: the width of one is worked out from the width there is. */
export function Cols({ children, min, gap }: PlatformColsProps) {
  const [width, setWidth] = useState(0);
  const items = Children.toArray(children);
  const fit = Math.max(1, Math.floor((width + gap) / (min + gap)));
  const beside = Math.min(fit, Math.max(1, items.length));
  const each = width === 0 ? '100%' : Math.floor((width - gap * (beside - 1)) / beside);
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap, alignItems: 'stretch' }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {Children.map(items, (item) => (
        <View style={{ width: each }}>{item}</View>
      ))}
    </View>
  );
}
