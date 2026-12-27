/**
 * Whether a standing approval will release a task that is only planned. The release step asks the same with
 * the finished text in hand (chapter 28 section 2.3). Here what is not known yet does not speak against it.
 */
import {
  type StandingKind,
  standingKind,
  standingKindSchema,
} from '@superseo/api-contract/manifest/standing-kinds';
import { tierOn } from '../release/place.ts';
import { standingScopes } from '../release/scope.ts';
import type { AccountRow, PlaceRow, StandingRow, TaskRow } from './types.ts';

export interface CoverContext {
  readonly places: ReadonlyMap<string, PlaceRow>;
  readonly accounts: ReadonlyMap<string, AccountRow>;
}

type Scoped = { readonly [Kind in StandingKind]: (scope: unknown, task: TaskRow, held: Around) => boolean };
interface Around {
  readonly place: PlaceRow | undefined;
}

const words = (scope: unknown, task: TaskRow): boolean => {
  const read = standingScopes.post_api.safeParse(scope);
  return (
    read.success &&
    read.data.campaign === task.campaign_id &&
    (task.text_kind === null || read.data.text_kinds.includes(task.text_kind))
  );
};

const inside: Scoped = {
  post_api: words,
  reply_api: words,
  browser_post: words,
  review_reply(scope, { review }) {
    const read = standingScopes.review_reply.safeParse(scope);
    if (!read.success) return false;
    if (review === null) return true;
    const { star_range, review_kinds } = read.data;
    const kinds: readonly string[] = review_kinds;
    return (
      !review.hostile &&
      (review.kind === null || kinds.includes(review.kind)) &&
      review.stars >= star_range.from &&
      review.stars <= star_range.to
    );
  },
  email_first(scope, task) {
    const read = standingScopes.email_first.safeParse(scope);
    return read.success && read.data.campaign === task.campaign_id;
  },
  email_answer(scope, task) {
    const read = standingScopes.email_answer.safeParse(scope);
    return read.success && read.data.campaign === task.campaign_id;
  },
  listing_change(scope, { fields }) {
    const read = standingScopes.listing_change.safeParse(scope);
    return read.success && fields.every((field) => read.data.fields.includes(field));
  },
  directory_form(scope, _task, { place }) {
    const read = standingScopes.directory_form.safeParse(scope);
    return read.success && place?.directory_kind === read.data.directory_kind;
  },
};

/** Whether the place lets anything leave under this standing approval. */
export function placeAllows(
  standing: StandingRow,
  place: PlaceRow | undefined,
  /** A scope covers the own channel. A task that answers somebody else's thread is outside it. */
  inOwnChannel = true,
): boolean {
  const kind = standingKindSchema.safeParse(standing.kind);
  if (!kind.success) return false;
  const { place_tier, names_venue } = standingKind(kind.data);
  if (!names_venue) return true;
  // The admin switched on, for this account, that the platform posts there as the person.
  if (kind.data === 'browser_post' && !place?.posts_as.has(standing.account_id ?? '')) return false;
  if (place === undefined || place_tier === null) return place !== undefined;
  return tierOn(place, standing.account_id, inOwnChannel ? 'own_channel' : 'elsewhere') === place_tier;
}

export function covers(standing: StandingRow, task: TaskRow, around: CoverContext): boolean {
  const kind = standingKindSchema.safeParse(standing.kind);
  if (!kind.success || standing.product_id !== task.product_id || standing.route !== task.route) return false;
  // What a person's coding agent wrote always waits for a yes. Chapter 28 section 2.2.
  if (task.written_by_agent) return false;
  const { task_kinds, names_venue, from } = standingKind(kind.data);
  if (!task_kinds.includes(task.kind)) return false;
  if (names_venue && from !== 'mailbox' && standing.venue_id !== task.venue_id) return false;
  if (task.account_id !== null && standing.account_id !== task.account_id) return false;
  if (task.mailbox_id !== null && standing.mailbox_id !== task.mailbox_id) return false;
  const place = around.places.get(task.venue_id ?? standing.venue_id ?? '');
  return (
    placeAllows(standing, place, task.in_own_channel) && inside[kind.data](standing.scope, task, { place })
  );
}
