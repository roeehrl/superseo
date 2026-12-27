/**
 * One look at a post of ours: through the API of its network where that shows what a stranger sees, and else on its
 * public page. Chapter 13 section 5.9, chapter 04 section 3. It never holds a transaction open, and it changes
 * nothing: `check.ts` says what the look means for the placement.
 */
import { isConnectorError } from '@superseo/connectors';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { asksOf } from '../github_jobs/reading.ts';
import { isBy, type Numbers, type Reader } from './networks.ts';
import { lookAtPage } from './page.ts';
import { isAsSaid, linkIsIn, type Said, type TaggedLink } from './text.ts';

export interface ToLookFor {
  readonly url: string;
  readonly provider_ref: string | null;
  /** The address is that of a profile or a listing, and of no post. */
  readonly is_shared_url: boolean;
  readonly product_id: string | null;
  readonly venue_id: string;
  readonly handle: string | null;
  /** As it was approved, or as the task showed it. */
  readonly said: Said | null;
  /** The text with which the platform saw it before. */
  readonly seen_as: string | null;
  /** A person posted it and may have written it anew, and the platform has not seen it yet. */
  readonly may_differ: boolean;
  readonly link: TaggedLink | null;
}

export interface Capture {
  readonly text: string;
  /** The picture that a browser took, in the file store. */
  readonly screenshot_key: string | null;
}
export type Look =
  | {
      readonly kind: 'seen';
      readonly by: 'api' | 'listener';
      readonly url: string | null;
      /** As found. Null: the page does not say where the post begins and ends. */
      readonly text: string | null;
      /** The text above was cut out of a page, and can hold words of the site. */
      readonly is_cut_out: boolean;
      /** Whether it is what was approved. Null: there is no text to hold it against. */
      readonly is_as_said: boolean | null;
      readonly author: string | null;
      /** Null: no link of ours belongs in it. */
      readonly has_link: boolean | null;
      readonly numbers: Numbers;
      readonly capture: Capture;
    }
  | {
      readonly kind: 'missed';
      readonly by: 'api' | 'listener';
      readonly note: string;
      /** Its author sees it, and nobody else does. */
      readonly is_hidden?: boolean;
      readonly capture?: Capture;
    }
  /** Nobody could look. It says nothing of the post. */
  | {
      readonly kind: 'unread';
      readonly by: 'api' | 'listener';
      readonly note: string;
      /** No stranger can read the place, as behind a sign-in. Left out: it did not answer, or did not say enough. */
      readonly is_closed?: true;
    };

/** After these the network's API does not say it to us, and the public page may. */
const looksElsewhere: ReadonlySet<string> = new Set([
  'app_refused',
  'forbidden',
  'invalid',
  'not_connected',
  'paused',
  'connector_off',
  'budget_spent',
  'not_selected',
]);

/** Null: the API does not say whether a stranger sees it. */
async function lookByApi(
  ctx: JobContext,
  org_id: string,
  { network, provider, connection_id, is_own }: Reader,
  asked: ToLookFor,
): Promise<{ look: Look; isSure: boolean } | null> {
  if (network.look === undefined) return null;
  try {
    const seen = await network.look({
      ...asksOf(ctx, org_id, { provider, connection_id }),
      is_own,
      ...asked,
    });
    if (seen === null) return null;
    if ('unknown' in seen) {
      return { look: { kind: 'unread', by: 'api', note: seen.unknown }, isSure: true };
    }
    if (!seen.found) {
      const note = 'The network has no post at this address';
      return { look: { kind: 'missed', by: 'api', note }, isSure: true };
    }
    const { post, seen_by_others } = seen;
    const said = [post.title, post.text].filter((part) => part !== '').join('\n\n');
    const capture: Capture = { text: said, screenshot_key: null };
    if (seen_by_others === false) {
      const note = 'Its author sees it, and nobody else does';
      return { look: { kind: 'missed', by: 'api', note, is_hidden: true, capture }, isSure: true };
    }
    if (asked.handle !== null && post.author !== null && !isBy(post.author, asked.handle)) {
      const note = `The post at this address is by another account than ${asked.handle}`;
      return { look: { kind: 'missed', by: 'api', note, capture }, isSure: true };
    }
    return {
      look: {
        kind: 'seen',
        by: 'api',
        url: post.url,
        text: post.text,
        is_cut_out: false,
        is_as_said: asked.said === null ? null : isAsSaid(asked.said, post.text, said, post.is_whole),
        author: post.author?.handle ?? null,
        has_link: asked.link === null ? null : linkIsIn(asked.link, [post.text, ...post.links]),
        numbers: post.numbers,
        capture,
      },
      isSure: seen_by_others === true,
    };
  } catch (error) {
    if (!isConnectorError(error)) throw error;
    if (error.kind === 'not_found') {
      return { look: { kind: 'missed', by: 'api', note: error.message }, isSure: true };
    }
    if (!looksElsewhere.has(error.kind)) throw error;
    ctx.log.info({ provider, because: error.kind }, 'The public page is read in place of the API');
    return null;
  }
}

/** `key` is the same for each try of the same look. */
export async function lookFor(
  ctx: JobContext,
  org_id: string,
  reader: Reader | null,
  asked: ToLookFor & { readonly key: string },
): Promise<Look | Later> {
  const api = reader === null ? null : await lookByApi(ctx, org_id, reader, asked);
  if (api?.isSure) return api.look;
  const page = await lookAtPage(ctx, org_id, asked);
  // The account's own connection sees it. That a page is closed to strangers does not make it live.
  if (api === null || 'later' in page || page.kind === 'missed') return page;
  if (page.kind === 'unread') {
    const note = `The network shows it to its author, and whether others see it could not be checked: ${page.note}`;
    return { ...page, by: 'api', note };
  }
  const { look } = api;
  return look.kind === 'seen' ? { ...look, by: 'listener', capture: page.capture } : page;
}
