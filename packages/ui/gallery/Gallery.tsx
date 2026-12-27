import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AnchorProvider, type AnchorRegistry, PageHead, Stack, useTheme } from '../src/index.ts';
import { type GalleryPart, Shown } from './part.tsx';
import { basics } from './sections/basics.tsx';
import { controls } from './sections/controls.tsx';
import { over } from './sections/over.tsx';
import { records } from './sections/records.tsx';
import { surfaces } from './sections/surfaces.tsx';

/**
 * The charts and the diagrams show themselves: a `gallery.tsx` in a folder of `src` whose default export is a
 * list of parts is taken up without a line here.
 */
const found = import.meta.glob<{ default: readonly GalleryPart[] }>('../src/*/gallery.tsx', { eager: true });
const beside = Object.values(found).flatMap((module) => module.default);

export const parts: readonly GalleryPart[] = [
  ...basics,
  ...controls,
  ...surfaces,
  ...records,
  ...over,
  ...beside,
];

export interface GalleryProps {
  registry: AnchorRegistry;
  actions?: ReactNode;
  only?: readonly GalleryPart[];
}

/** Every piece in every state, in the theme that is around it. */
export function Gallery({ registry, actions, only = parts }: GalleryProps) {
  const { colors, width } = useTheme();
  return (
    <AnchorProvider registry={registry}>
      <View
        role="main"
        style={{ backgroundColor: colors.paper, padding: width === 'phone' ? 16 : 32, minHeight: '100%' }}
      >
        <View style={{ width: '100%', maxWidth: 1120, alignSelf: 'center' }}>
          <Stack gap={48}>
            <PageHead title="Every piece of the kit" eyebrow="Design kit" actions={actions} />
            {only.map((part) => (
              <Shown key={part.name} {...part} />
            ))}
          </Stack>
        </View>
      </View>
    </AnchorProvider>
  );
}
