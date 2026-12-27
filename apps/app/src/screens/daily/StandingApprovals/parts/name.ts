import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { useWords } from '@superseo/screens/define';

const kindWords = {
  post_api: 'standingApprovals.kind.post_api',
  reply_api: 'standingApprovals.kind.reply_api',
  review_reply: 'standingApprovals.kind.review_reply',
  email_first: 'standingApprovals.kind.email_first',
  email_answer: 'standingApprovals.kind.email_answer',
  listing_change: 'standingApprovals.kind.listing_change',
  directory_form: 'standingApprovals.kind.directory_form',
  browser_post: 'standingApprovals.kind.browser_post',
} as const satisfies Record<StandingKind, string>;

/** "Posts through the API, hopsesh in Bluesky": what a card of the list is called. */
export function standingName(
  t: ReturnType<typeof useWords>['t'],
  {
    kind,
    product,
    place,
  }: {
    readonly kind: StandingKind;
    readonly product: { readonly name: string } | null;
    readonly place: { readonly name: string } | null;
  },
): string {
  const said = {
    kind: t(kindWords[kind]),
    product: product?.name ?? t('standingApprovals.card.no_product'),
  };
  return place === null
    ? t('standingApprovals.card.title_anywhere', said)
    : t('standingApprovals.card.title', { ...said, place: place.name });
}
