/** Local helpers for AnswerSources. */
import { Reading } from '@superseo/screens/answer';
import type { DataOf } from '@superseo/screens/define';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import { Announce, Button, Empty, Note, PageHead, Stack } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export type CitedSourceKind = DataOf<'main', 'sample.source_list'>['items'][number]['kind'];
export type WayInKind = DataOf<'main', 'sample.source_list'>['items'][number]['way_in'];
export type ListingKind = DataOf<'main', 'venue.listing_list'>['items'][number]['kind'];
export type ListingState = DataOf<'main', 'venue.listing_list'>['items'][number]['state'];
export type FindingResult = DataOf<'main', 'source.finding_list'>['items'][number]['result'];

export const sourceKindWords = {
  own_page: 'answerSources.sources.kind_own_page',
  review_directory: 'answerSources.sources.kind_review_directory',
  community_thread: 'answerSources.sources.kind_community_thread',
  comparison_article: 'answerSources.sources.kind_comparison_article',
  list_article: 'answerSources.sources.kind_list_article',
  news: 'answerSources.sources.kind_news',
  documentation: 'answerSources.sources.kind_documentation',
  video: 'answerSources.sources.kind_video',
  store_page: 'answerSources.sources.kind_store_page',
  other_product: 'answerSources.sources.kind_other_product',
  other: 'answerSources.sources.kind_other',
} as const satisfies Record<CitedSourceKind, string>;

export const wayInWords = {
  form: 'answerSources.sources.way_form',
  author: 'answerSources.sources.way_author',
  thread: 'answerSources.sources.way_thread',
  pull_request: 'answerSources.sources.way_pull_request',
  ours: 'answerSources.sources.way_ours',
  none: 'answerSources.sources.way_none',
} as const satisfies Record<WayInKind, string>;

export const listingKindWords = {
  directory: 'answerSources.listings.kind_directory',
  review_site: 'answerSources.listings.kind_review_site',
  registry: 'answerSources.listings.kind_registry',
  curated_list: 'answerSources.listings.kind_curated_list',
  assistant_directory: 'answerSources.listings.kind_assistant_directory',
} as const satisfies Record<ListingKind, string>;

export const listingStateWords = {
  absent: 'answerSources.listings.state_absent',
  submitted: 'answerSources.listings.state_submitted',
  listed: 'answerSources.listings.state_listed',
  rejected: 'answerSources.listings.state_rejected',
  out_of_date: 'answerSources.listings.state_out_of_date',
} as const satisfies Record<ListingState, string>;

export const findingResultWords = {
  pass: 'answerSources.crawlers.result_pass',
  fail: 'answerSources.crawlers.result_fail',
  warn: 'answerSources.crawlers.result_warn',
  not_applicable: 'answerSources.crawlers.result_not_applicable',
  could_not_check: 'answerSources.crawlers.result_could_not_check',
} as const satisfies Record<FindingResult, string>;

export function OfProduct({
  address,
  title,
  gone,
  children,
}: {
  address: string;
  title: string;
  gone: { says: string; action: string; href: string };
  children: (product: Product) => ReactNode;
}) {
  const products = useAllProducts();
  const product = products.data?.items.find(({ key }) => key === address);
  if (product !== undefined) return children(product);
  return (
    <Stack gap={24}>
      <PageHead title={title} />
      <Reading read={products}>
        {() => (
          <Empty
            icon="box"
            anchor="no-product"
            action={<Button label={gone.action} href={gone.href} anchor="all-products" />}
          >
            {gone.says}
          </Empty>
        )}
      </Reading>
    </Stack>
  );
}

export function useTold(): readonly [ReactNode, (says: string) => void] {
  const [says, setSays] = useState<string | null>(null);
  return [
    <Announce key="told">
      {says === null ? null : <Note state="fair" icon="check" title={says} anchor="told" />}
    </Announce>,
    setSays,
  ];
}
