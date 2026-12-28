/** The two shapes of the pages before a session. They stand in the bare frame, and reach the edges of the window. */
import { useTheme } from '@superseo/ui';
import { Contours } from '@superseo/ui/charts';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useEngine } from '../../define/engine.ts';
import { useBareFrame } from '../../shell/page-frame.tsx';

/** As wide as the form is drawn. */
const column = 432;

/** The host that a person signs in at: that of the page, and on a phone that of the API. */
export function useHost(): string {
  const { platform, config } = useEngine();
  return new URL(platform.origin ?? config.apiOrigin).host;
}

/** What the product is on one half, over the contours, and the form in the middle of the other. */
export function Halves({ about, children }: { about: ReactNode; children: ReactNode }) {
  const { colors } = useTheme();
  useBareFrame({ flush: true, end: useHost() });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', flexGrow: 1 }}>
      <Contours
        style={{ flexGrow: 13, flexShrink: 1, flexBasis: 0, borderEndWidth: 1, borderColor: colors.line }}
      >
        <View style={{ flexGrow: 1, gap: 32, justifyContent: 'space-between', padding: 48 }}>{about}</View>
      </Contours>
      <View style={{ flexGrow: 10, flexShrink: 1, flexBasis: 0, justifyContent: 'center', padding: 24 }}>
        <Column>{children}</Column>
      </View>
    </View>
  );
}

/** A page of one question, or all of the sign-in where there is no room for two halves. */
export function Narrow({ children }: { children: ReactNode }) {
  useBareFrame({ flush: true, end: useHost() });
  return (
    <View style={{ paddingHorizontal: 24, paddingVertical: 48 }}>
      <Column>{children}</Column>
    </View>
  );
}

const Column = ({ children }: { children: ReactNode }) => (
  <View style={{ width: '100%', maxWidth: column, alignSelf: 'center', gap: 16 }}>{children}</View>
);
