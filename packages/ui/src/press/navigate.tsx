import { createContext, type ReactNode, useContext } from 'react';
import { type GestureResponderEvent, Linking, Platform } from 'react-native';

export type Navigate = (href: string) => void;

const Context = createContext<Navigate | null>(null);

/** The router of the app. The pieces draw real links, and give an ordinary click on one to this. */
export function NavigateProvider({ navigate, children }: { navigate: Navigate; children: ReactNode }) {
  return <Context value={navigate}>{children}</Context>;
}

/** Whether an address leaves the app. */
export const leavesApp = (href: string): boolean => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(href);

interface ClickOfBrowser {
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly button?: number;
}

/**
 * What a press on a link does. In a browser a press with a key held, and every link that leaves the app, stay
 * the browser's own.
 */
export function useFollow(
  href: string | undefined,
  onPress: (() => void) | undefined,
): (event: GestureResponderEvent) => void {
  const navigate = useContext(Context);
  return (event) => {
    if (href === undefined) return onPress?.();
    if (Platform.OS === 'web') {
      const click = event.nativeEvent as unknown as ClickOfBrowser;
      if (click.metaKey || click.ctrlKey || click.shiftKey || (click.button ?? 0) !== 0) return;
      onPress?.();
      if (leavesApp(href) || navigate === null) return;
      event.preventDefault();
      navigate(href);
      return;
    }
    onPress?.();
    if (leavesApp(href)) void Linking.openURL(href).catch(() => undefined);
    else navigate?.(href);
  };
}

/** What a link of the page carries. One that leaves the app opens beside it and tells the other side nothing. */
export const linkProps = (href: string) =>
  leavesApp(href) && !/^mailto:|^tel:/i.test(href)
    ? { href, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
    : { href };
