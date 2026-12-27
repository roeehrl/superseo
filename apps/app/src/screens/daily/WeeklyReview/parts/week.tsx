import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { type DataOf, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, ProductDot, productColor, Row, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export type Week = DataOf<'main', 'weekly.get'>;
export type Item = Week['went_out']['items'][number];
export type Opened = Week['went_out']['opened'][number];
export type Standing = Week['standing']['working'][number];

export const slash = ' · ';
/** No event tells that the week reads differently, so each act names it. */
export const refresh = ['weekly.get', 'queue.runway_get', 'queue.get'] as const;

const dayMs = 86_400_000;
/** The middle of a day, for the formatter: the day is the same in every time zone of a customer. */
export const noon = (day: string): string => `${day}T12:00:00.000Z`;
export const dayAfter = (day: string, days: number): string =>
  new Date(new Date(noon(day)).getTime() + days * dayMs).toISOString().slice(0, 10);

/** The moment at which a day begins in a time zone. */
export function midnight(day: string, zone: string): number {
  const guess = new Date(`${day}T00:00:00.000Z`).getTime();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(guess);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return guess - (Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute')) - guess);
}

const kindWords = {
  post_api: 'weeklyReview.kind.post_api',
  reply_api: 'weeklyReview.kind.reply_api',
  review_reply: 'weeklyReview.kind.review_reply',
  email_first: 'weeklyReview.kind.email_first',
  email_answer: 'weeklyReview.kind.email_answer',
  listing_change: 'weeklyReview.kind.listing_change',
  directory_form: 'weeklyReview.kind.directory_form',
  browser_post: 'weeklyReview.kind.browser_post',
} as const satisfies Record<StandingKind, string>;

/** "Posts through the API, hopsesh in Bluesky", as the list of standing approvals calls it. */
export function useStandingName(): (one: {
  kind: StandingKind;
  product: { name: string } | null;
  place: { name: string } | null;
}) => string {
  const { t } = useWords();
  return ({ kind, product, place }) => {
    const said = { kind: t(kindWords[kind]), product: product?.name ?? t('weeklyReview.name.no_product') };
    return place === null
      ? t('weeklyReview.name.anywhere', said)
      : t('weeklyReview.name.place', { ...said, place: place.name });
  };
}

/** The products of the organization by their id, with the key of their pages and the place of their colour. */
export function useProductOf() {
  const read = useProducts();
  return (id: string | null) =>
    id === null || read.state !== 'ready' ? undefined : read.data.items.find((one) => one.id === id);
}

export function ProductName({ id }: { id: string | null }) {
  const one = useProductOf()(id);
  if (one === undefined) return null;
  return (
    <Row gap={6}>
      <ProductDot color={productColor(one.place)} />
      <Text size="small">{one.name}</Text>
    </Row>
  );
}

/** The first of a long list, and all of it when a person asks. */
export function useSome<One>(
  items: readonly One[],
  most: number,
): { readonly shown: readonly One[]; readonly more: ReactNode } {
  const { t, format } = useWords();
  const [isAll, setAll] = useState(false);
  if (items.length <= most) return { shown: items, more: null };
  return {
    shown: isAll ? items : items.slice(0, most),
    more: (
      <Row pad={12}>
        <Button
          label={
            isAll
              ? t('weeklyReview.show.fewer')
              : t('weeklyReview.show.all', { n: format.number(items.length) })
          }
          kind="ghost"
          size="small"
          expanded={isAll}
          onPress={() => setAll(!isAll)}
        />
      </Row>
    ),
  };
}
