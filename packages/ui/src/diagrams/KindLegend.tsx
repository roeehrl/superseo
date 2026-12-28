/** What each look of a card means. It stands under a diagram, for the looks that the diagram uses. */
import { View } from 'react-native';
import { Drawing } from '../charts/Drawing.tsx';
import type { Shape } from '../charts/shapes.ts';
import { BareText } from '../text/Text.tsx';
import { type NodeKind, nodeLooks } from './model.ts';

export interface KindEntry {
  kind: NodeKind;
  label: string;
}

function swatch(kind: NodeKind): Shape {
  const { text: _, ...look } = nodeLooks[kind];
  return kind === 'decision'
    ? { kind: 'path', steps: [['M', 11, 0], ['L', 22, 7], ['L', 11, 14], ['L', 0, 7], ['Z']], ...look }
    : { kind: 'rect', x: 0.5, y: 0.5, w: 21, h: 13, r: 3, ...look };
}

export function KindLegend({ kinds }: { kinds: readonly KindEntry[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 }}>
      {kinds.map(({ kind, label }) => (
        <View key={kind} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Drawing width={22} height={14} shapes={[swatch(kind)]} />
          <BareText size="small" tone="dim">
            {label}
          </BareText>
        </View>
      ))}
    </View>
  );
}
