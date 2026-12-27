/** Where the page is, and how it goes elsewhere. The apps give Expo Router's, and a test the one below. */
import type { RawParams } from './address.ts';
import { matchAddress } from './address.ts';
import type { ScreenInfo } from './app.ts';
import { createStore, type Store } from './store.ts';

export interface Place {
  /** The pattern of the route, such as `/lessons/[lesson]`. Empty: no address was read yet. */
  readonly pattern: string;
  readonly raw: RawParams;
  /** The address with its query. */
  readonly address: string;
}

export interface Router {
  readonly place: Store<Place>;
  push(address: string): void;
  replace(address: string): void;
  /** The page before. Where there is none, `otherwise`. */
  back(otherwise: string): void;
}

/** A router with a history of its own, for tests and for a part that is drawn outside the app. */
export function createMemoryRouter(
  screens: readonly ScreenInfo[],
  first: string,
): Router & { readonly history: readonly string[] } {
  const placeOf = (address: string): Place => {
    const match = matchAddress(screens, address);
    return { pattern: match?.pattern ?? '', raw: match?.raw ?? {}, address };
  };
  const history = [first];
  const place = createStore(placeOf(first));
  const show = () => place.set(placeOf(history.at(-1) ?? first));
  return {
    history,
    place,
    push(address) {
      history.push(address);
      show();
    },
    replace(address) {
      history.splice(-1, 1, address);
      show();
    },
    back(otherwise) {
      if (history.length > 1) history.pop();
      else history.splice(0, 1, otherwise);
      show();
    },
  };
}
