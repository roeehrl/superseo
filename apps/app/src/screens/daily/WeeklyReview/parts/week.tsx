import { type DataOf, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, ProductDot, productColor, Row, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export { midnightOf as midnight, plusDays as dayAfter, useStandingName } from '@superseo/screens/records';

export type Week = DataOf<'main', 'weekly.get'>;
export type Item = Week['went_out']['items'][number];
export type Opened = Week['went_out']['opened'][number];
export type Standing = Week['standing']['working'][number];

export const slash = ' · ';
/** No event tells that the week reads differently, so each act names it. */
export const refresh = ['weekly.get', 'queue.runway_get', 'queue.get'] as const;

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
