/**
 * The live view of one session: pictures out, to each view that the platform started, one on its way at a time.
 * A slow line gets fewer pictures and never old ones (24 section 10, "The live view").
 */

import type { Clock } from '@superseo/api-contract/primitives';
import type { ArgsOf, BrokerAsks, MachineLink } from '@superseo/browser-protocol';
import { liveLimits } from '@superseo/browser-protocol';
import type { Page } from '../page/page.ts';
import type { Eyes, Look } from './eyes.ts';

interface View {
  readonly args: ArgsOf<BrokerAsks, 'live_start'>;
  n: number;
  /** A picture that this view has not been sent. */
  next: Look | null;
  isSending: boolean;
}

export function createLiveViews(options: {
  readonly session_id: string;
  readonly link: Pick<MachineLink, 'ask'>;
  readonly eyes: Eyes;
  readonly page: Page;
  /** The clock of the machine: pictures follow the eye and not the platform's day. */
  readonly pace: Clock;
}) {
  const { session_id, link, eyes, page, pace } = options;
  const views = new Map<string, View>();

  async function fitted(view: View, look: Look): Promise<Look> {
    const { width_most } = view.args;
    if (width_most >= Math.min(look.width, liveLimits.width_most)) return look;
    const smaller = await page.picture(Number.POSITIVE_INFINITY, width_most, view.args.quality);
    return { ...smaller, url: look.url };
  }

  async function pump(live_id: string, view: View): Promise<void> {
    if (view.isSending) return;
    view.isSending = true;
    try {
      while (views.get(live_id) === view && view.next !== null) {
        const look = await fitted(view, view.next);
        view.next = null;
        // The eyes may have been shut meanwhile, and then this picture is not shown to anyone.
        if (eyes.newest === null) return;
        view.n += 1;
        const { goes_on } = await link.ask('live_frame', { live_id, session_id, n: view.n, ...look });
        if (!goes_on) views.delete(live_id);
        await pace.wait(1000 / Math.min(view.args.frames_per_second, liveLimits.frames_per_second));
      }
    } catch {
      // The line fell or the page is gone. The next picture tries again.
    } finally {
      view.isSending = false;
    }
  }

  return {
    get count(): number {
      return views.size;
    },
    start(args: ArgsOf<BrokerAsks, 'live_start'>): void {
      const before = views.get(args.live_id);
      const view: View = { args, n: before?.n ?? 0, next: eyes.newest, isSending: false };
      views.set(args.live_id, view);
      void pump(args.live_id, view);
    },
    stop(live_id: string): void {
      views.delete(live_id);
    },
    look(look: Look): void {
      for (const [live_id, view] of views) {
        view.next = look;
        void pump(live_id, view);
      }
    },
    end(): void {
      views.clear();
    },
  };
}
export type LiveViews = ReturnType<typeof createLiveViews>;
