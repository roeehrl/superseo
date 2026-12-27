/** Expo Router as the router of the engine. */
import { router as expo, type Href, useGlobalSearchParams, usePathname, useSegments } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useEngine } from './engine.ts';
import { usePlace } from './place.tsx';
import type { Place, Router } from './router.ts';
import { createStore, useStore, type WritableStore } from './store.ts';

/** Without the groups, which are in the tree of the files and in no address. */
const patternOf = (segments: readonly string[]) =>
  `/${segments.filter((part) => !/^\(.*\)$/.test(part)).join('/')}`;

/** The place that Expo Router has, read again whenever it moves. */
export function useExpoPlace(): Place {
  const segments: readonly string[] = useSegments();
  const path = usePathname();
  const given: Readonly<Record<string, string | string[] | undefined>> = useGlobalSearchParams();
  const text = JSON.stringify([patternOf(segments), path, given]);
  return useMemo(() => {
    const [pattern, pathname, raw] = JSON.parse(text) as [string, string, Record<string, string | string[]>];
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(raw)) {
      if (pattern.split('/').includes(`[${name}]`)) continue;
      query.set(name, typeof value === 'string' ? value : (value[0] ?? ''));
    }
    return { pattern, raw, address: `${pathname}${query.size === 0 ? '' : `?${query}`}` };
  }, [text]);
}

export type ExpoRouter = Router & { readonly place: WritableStore<Place> };

export function createExpoRouter(): ExpoRouter {
  const place = createStore<Place>({ pattern: '', raw: {}, address: '/' });
  return {
    place,
    push: (address) => expo.push(address as Href),
    replace(address) {
      const [path, query = ''] = address.split('?');
      const [here, before = ''] = place.get().address.split('?');
      if (path !== here) return expo.replace(address as Href);
      // The page stays, with what a person typed on it: a route that is replaced would be made anew.
      const gone = [...new URLSearchParams(before).keys()].map((name) => [name, undefined] as const);
      return expo.setParams(Object.fromEntries([...gone, ...new URLSearchParams(query)]));
    },
    back(otherwise) {
      if (expo.canGoBack()) expo.back();
      else expo.replace(otherwise as Href);
    },
  };
}

/** Before anything that is drawn acts on where it is. */
export function useTellPlace(router: ExpoRouter, place: Place): void {
  useLayoutEffect(() => router.place.set(place), [router, place]);
}

/**
 * The way back that no button of ours goes: the browser's, a gesture, the button of an Android phone. With unsaved
 * edits it waits until the person was asked.
 */
export function ExpoGuard() {
  const engine = useEngine();
  const isDirty = useStore(engine.holds).includes('dirty');
  const allowed = useStore(engine.allowed);
  useEffect(() => engine.guard(), [engine]);
  usePreventRemove(isDirty && allowed === null, ({ repeat }) => engine.askToLeave(repeat));
  useEffect(() => allowed?.go(), [allowed]);
  // The router goes a moment after it was told. Until it is elsewhere, the guard must not close again.
  const { address } = usePlace();
  useEffect(() => () => engine.allowed.set(null), [engine, address]);
  return null;
}
