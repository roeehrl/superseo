/** Local helpers for AnswerSources. */
import { Reading } from '@superseo/screens/answer';
import { type Product, useProducts } from '@superseo/screens/shell';
import { Announce, Button, Empty, Note, PageHead, Stack } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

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
  const products = useProducts();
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
