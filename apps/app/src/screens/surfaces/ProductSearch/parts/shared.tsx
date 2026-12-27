/** Local helpers for ProductSearch so it stays self-contained. */
import { Reading } from '@superseo/screens/answer';
import { useHold } from '@superseo/screens/define';
import { type Product, useProducts } from '@superseo/screens/shell';
import { Announce, Button, Empty, Modal, type ModalProps, Note, PageHead, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export const separator = ' · ';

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

export function Asking({
  about,
  closeLabel,
  children,
  ...dialog
}: Omit<ModalProps, 'open'> & { about?: string | undefined }) {
  useHold('dialog', true);
  return (
    <Modal open closeLabel={closeLabel} {...dialog}>
      <Stack gap={12}>
        {about === undefined ? null : (
          <Text size="small" tone="dim">
            {about}
          </Text>
        )}
        {children}
      </Stack>
    </Modal>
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

export function toMillis(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

export function isDatePair(window: string): boolean {
  return /^\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d$/.test(window);
}
