import type { Direction } from '@superseo/i18n';
import type { CSSProperties, ReactNode } from 'react';
import { View } from 'react-native';
import type { Theme } from '../../theme/theme.ts';
import { web } from '../../web.ts';

export interface RootProps {
  theme: Theme;
  direction: Direction;
  language: string | undefined;
  children: ReactNode;
}

/** What a style of React Native cannot say. The ring shows for whoever moves by keyboard. */
const rules = `
:focus-visible { outline: 2px solid var(--superseo-focus, currentColor); outline-offset: 2px; }
[data-superseo-choice]:has(select:focus-visible) { outline: 2px solid var(--superseo-focus, currentColor); outline-offset: 2px; }
[data-quiet]:focus { outline: none; }
[data-table-head] { overflow-wrap: normal !important; word-break: normal !important; }
@keyframes superseo-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.superseo-spin { animation: superseo-spin 0.8s linear infinite; }
@media (prefers-reduced-motion: reduce) { .superseo-spin { animation: none; } }
`;

/** Both boxes only carry what is inherited: the direction, the browser's own colours and that of the ring. */
export function Root({ theme, direction, language, children }: RootProps) {
  const inherited: CSSProperties & Record<`--${string}`, string> = {
    display: 'contents',
    colorScheme: theme.scheme === 'night' ? 'dark' : 'light',
    '--superseo-focus': theme.colors.sea,
  };
  return (
    <div style={inherited} data-scheme={theme.scheme} lang={language}>
      <style href="superseo-ui" precedence="default">
        {rules}
      </style>
      {/* Given a language too, react-native-web would go by that and not by the direction. */}
      <View style={{ display: 'contents' }} {...web({ dir: direction })}>
        {children}
      </View>
    </div>
  );
}
