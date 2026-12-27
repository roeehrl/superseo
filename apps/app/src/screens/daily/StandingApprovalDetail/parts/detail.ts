import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { DataOf } from '@superseo/screens/define';

export type Detail = DataOf<'main', 'standing.get'>;
export type Released = DataOf<'main', 'standing.release_list'>['items'][number];

/** What an act on it makes old. */
export const refresh = [
  'standing.get',
  'standing.preview',
  'standing.release_list',
  'approval.list',
  'event.list',
] as const;

export const kindWords = {
  post_api: 'standingApprovalDetail.kind.post_api',
  reply_api: 'standingApprovalDetail.kind.reply_api',
  review_reply: 'standingApprovalDetail.kind.review_reply',
  email_first: 'standingApprovalDetail.kind.email_first',
  email_answer: 'standingApprovalDetail.kind.email_answer',
  listing_change: 'standingApprovalDetail.kind.listing_change',
  directory_form: 'standingApprovalDetail.kind.directory_form',
  browser_post: 'standingApprovalDetail.kind.browser_post',
} as const satisfies Record<StandingKind, string>;

export const isOver = ({ state }: Pick<Detail, 'state'>): boolean =>
  state === 'ended' || state === 'declined';

export const slash = ' · ';
/** A key of the data as words: `weekly_note` is "weekly note". */
export const plain = (key: string): string => key.replaceAll('_', ' ');
