import { Platform } from 'react-native';

/** What react-native-web gives to the element of the page and React Native has no name for. */
export interface WebProps {
  href?: string | undefined;
  hrefAttrs?: { target?: string; rel?: string; download?: string | boolean } | undefined;
  dir?: 'ltr' | 'rtl' | 'auto' | undefined;
  lang?: string | undefined;
  id?: string | undefined;
  dataSet?: Record<string, string> | undefined;
  'aria-current'?: 'page' | 'step' | 'date' | 'true' | undefined;
  'aria-pressed'?: boolean | undefined;
  'aria-haspopup'?: 'menu' | 'dialog' | 'listbox' | undefined;
  'aria-controls'?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-required'?: boolean | undefined;
  'aria-sort'?: 'ascending' | 'descending' | 'none' | undefined;
  'aria-level'?: number | undefined;
  'aria-keyshortcuts'?: string | undefined;
  'aria-roledescription'?: string | undefined;
  /** Roles that only a browser has. */
  role?: string | undefined;
  onContextMenu?: ((event: { preventDefault(): void }) => void) | undefined;
}

/** `<View {...web({ 'aria-current': 'page' })} />`. Nothing at all on a phone. */
export function web(props: WebProps): object {
  if (Platform.OS !== 'web') return {};
  return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));
}

/**
 * The colour of the ring of focus for everything inside, where the ground is not one of the page's own. The ring is
 * the browser's, so a phone's app has none. It is a style of its own and never part of `StyleSheet.create`.
 */
export const focusRing = (color: string): object =>
  Platform.OS === 'web' ? { '--superseo-focus': color } : {};
