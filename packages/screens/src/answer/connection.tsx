import { Announce, Note } from '@superseo/ui';
import { useOffline } from '../data/use-act.ts';
import { useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import { useNotLive } from '../live/index.ts';

/**
 * One line over the page while it is not live: offline with the time of what is shown, or a stream that has been
 * away for ten seconds (chapter 05 sections 2 and 3). It is on every page, because the layout of the app draws it.
 */
export function ConnectionNote() {
  const { words, cache } = useEngine();
  const isOffline = useOffline();
  const notLive = useNotLive();
  const { at } = useStore(cache.reach);
  const title = !isOffline
    ? notLive
    : at === null
      ? words('fault.offline')
      : words('fault.offline_title', { at: words.format.time(at) });
  return (
    <Announce>
      {title === null ? null : (
        <Note state="watch" title={title} anchor="connection">
          {isOffline ? words('fault.offline_about') : null}
        </Note>
      )}
    </Announce>
  );
}
