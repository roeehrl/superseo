/**
 * What the page in front looks like, picture after picture, from the browser's own screencast. The film and the
 * live view both look through it. While a secret is typed it is shut: there is no picture then for anyone, and
 * none is kept for later (24 section 10.1).
 */

import type { Clock } from '@superseo/api-contract/primitives';
import { liveLimits, type Picture } from '@superseo/browser-protocol';
import type { Cdp, CdpEvent } from '../chrome/cdp.ts';
import type { Tab } from '../page/tabs.ts';

export type Look = Picture;

export function createEyes(options: {
  readonly cdp: Cdp;
  readonly clock: Clock;
  readonly hide: (address: string) => string;
  readonly onLook: (look: Look) => void;
}) {
  const { cdp, clock, hide, onLook } = options;
  let on: string | null = null;
  let address = '';
  let newest: Look | null = null;
  let isShut = false;
  const quietly = (work: Promise<unknown>) => void work.catch(() => {});

  const start = (session: string) =>
    quietly(
      cdp.send(
        'Page.startScreencast',
        {
          format: 'jpeg',
          quality: liveLimits.quality,
          maxWidth: liveLimits.width_most,
          maxHeight: liveLimits.width_most,
        },
        session,
      ),
    );
  const stop = (session: string) => quietly(cdp.send('Page.stopScreencast', undefined, session));

  return {
    /** Null while it is shut, and before the first. */
    get newest(): Look | null {
      return isShut ? null : newest;
    },
    turnTo(tab: Tab): void {
      if (on === tab.session) return;
      if (on !== null) stop(on);
      on = tab.session;
      address = tab.url;
      if (!isShut) start(tab.session);
    },
    seen(event: CdpEvent, tab: Tab): void {
      if (event.method !== 'Page.screencastFrame') return;
      const { data, metadata, sessionId } = event.params;
      quietly(cdp.send('Page.screencastFrameAck', { sessionId }, event.sessionId));
      if (event.sessionId !== on || isShut) return;
      address = tab.url;
      const scale = Math.min(1, liveLimits.width_most / metadata.deviceWidth);
      newest = {
        url: hide(address),
        at: clock.now().toISOString(),
        width: Math.max(1, Math.round(metadata.deviceWidth * scale)),
        height: Math.max(1, Math.round(metadata.deviceHeight * scale)),
        content_type: 'image/jpeg',
        base64: data,
      };
      onLook(newest);
    },
    /** From here on nothing is seen, and what was seen last is forgotten. */
    async shut(): Promise<void> {
      isShut = true;
      newest = null;
      if (on !== null) await cdp.send('Page.stopScreencast', undefined, on).catch(() => {});
    },
    open(): void {
      if (!isShut) return;
      isShut = false;
      // It begins with a picture of the page as it is now.
      if (on !== null) start(on);
    },
  };
}
export type Eyes = ReturnType<typeof createEyes>;
