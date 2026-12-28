/** Which kind of standing approval could cover a text that is posted, answered or handed in. Chapter 28 section 2.2. */
import { type StandingKind, standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import type { releasePayloadSchema } from '@superseo/api-contract/ops/main/approval';
import type { z } from 'zod';
import type { Place } from '../release/place.ts';

interface ShapeTask {
  readonly kind: string;
  readonly record_kind: string | null;
  readonly record_id: string | null;
}

/** The records by which a scope is held against a text that is no post. Chapter 28 section 2.2. */
const namedRecords: readonly string[] = ['store_review', 'store_listing', 'venue_listing'];
export const recordOf = (task: ShapeTask | null) =>
  task?.record_kind != null && task.record_id !== null && namedRecords.includes(task.record_kind)
    ? { kind: task.record_kind, id: task.record_id }
    : null;

const byTask = (task: ShapeTask | null, keys: readonly StandingKind[]): StandingKind | null =>
  standingKinds.find(
    ({ key, task_kinds }) =>
      keys.includes(key) && task !== null && (task_kinds as readonly string[]).includes(task.kind),
  )?.key ?? null;

/** What the kind of a text is read from: the draft, the task it was written for, its place and its way out. */
export interface Shape {
  readonly draft: { readonly answers_url: string | null };
  readonly task: ShapeTask | null;
  readonly place: Pick<Place, 'directory_kind'>;
  readonly route: z.output<typeof releasePayloadSchema>['route'];
}

/** The kind of standing approval that could cover it. Null: none ever does. Chapter 28 section 2.2. */
export function standingKindOf({ draft, task, place, route }: Shape): StandingKind | null {
  if (route === 'pull_request') return null;
  const named = byTask(task, ['review_reply', 'listing_change']);
  if (named !== null) return named === 'review_reply' && route === 'browser' ? null : named;
  if (route === 'browser') {
    return place.directory_kind !== null
      ? byTask(task, ['directory_form'])
      : (byTask(task, ['browser_post']) ?? (task === null ? 'browser_post' : null));
  }
  if (task !== null) return byTask(task, ['post_api', 'reply_api']);
  return draft.answers_url === null ? 'post_api' : 'reply_api';
}
