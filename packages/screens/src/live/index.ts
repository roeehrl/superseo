/** The stream of the tab, as the frame shows it and as `src/agent` hears it. */
import { useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import type { LiveState } from './reader.ts';

export {
  type BrowserLiveBlankReason,
  type BrowserLiveEndReason,
  type BrowserLiveFrame,
  type BrowserLiveHands,
  type BrowserLiveInput,
  type BrowserLiveMode,
  type BrowserLiveState,
  type BrowserLiveView,
  type UseBrowserLiveOptions,
  useBrowserLive,
} from './browser-live.ts';
export { type ChatAnswer, type ChatAnswerState, useChatAnswer } from './chat-stream.ts';
export type { LiveEvent, LiveState } from './reader.ts';

export const useLive = (): LiveState => useStore(useEngine().live);

/** "Not live, last read 09:41", once the stream has been away for 10 seconds. Null while all is well. */
export function useNotLive(): string | null {
  const { live, words } = useEngine();
  const now = useLive();
  if (now.state !== 'connecting' || !now.is_late) return null;
  return words('fault.not_live', { at: words.format.time(live.heardAt ?? now.since) });
}
