/** Product-scoped wrapper and shared helpers for ProductCommunities. */
import { Reading } from '@superseo/screens/answer';
import { useWords } from '@superseo/screens/define';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import { Button, Empty, PageHead, Stack } from '@superseo/ui';
import type { ReactNode } from 'react';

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

export const tieStateWords = {
  watching: 'productCommunities.tie_state.watching',
  active: 'productCommunities.tie_state.active',
  paused: 'productCommunities.tie_state.paused',
  closed: 'productCommunities.tie_state.closed',
} as const;

export function useVerificationLabel(state: string, lastVerifiedAt: string | null): string {
  const { t, format } = useWords();
  if (lastVerifiedAt === null) return t('productCommunities.verified_unverified');
  const day = format.day(lastVerifiedAt);
  if (state === 'due' || state === 'unverified') return t('productCommunities.verified_due', { day });
  return t('productCommunities.verified_ok', { day });
}
