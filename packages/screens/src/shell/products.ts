/** The products of the organization, for the menu, the header of a product and the command box. */
import { productStates } from '@superseo/api-contract/manifest/machines/product';
import { useMemo } from 'react';
import type { Read } from '../data/read.ts';
import type { RawParams } from '../define/address.ts';
import type { ScreenInfo } from '../define/app.ts';
import type { DataOf } from '../define/types.ts';
import { mostCounted, useMainRead } from './reads.ts';

export type Products = DataOf<'main', 'product.list'>;
export type Product = Products['items'][number] & {
  /** Its place among all products in the order in which they were made, the archived ones counted: its colour. */
  readonly place: number;
};
export interface PlacedProducts {
  readonly items: readonly Product[];
}

const every = productStates.map(({ key }) => key);

/** The archived ones too, for a page that is still open and for the colours. Plans allow far fewer than a page. */
export function useAllProducts(): Read<PlacedProducts> {
  const read = useMainRead(
    'product.list',
    { limit: mostCounted, states: every },
    { events: ['product.*', 'pause.*'] },
  );
  return useMemo(() => {
    if (read.state !== 'ready') return read;
    const { items } = read.data;
    // The newest is the first of the list.
    return { ...read, data: { items: items.map((one, at) => ({ ...one, place: items.length - 1 - at })) } };
  }, [read]);
}

/** Every state but archived: the products of the menu. */
export function useProducts(): Read<PlacedProducts> {
  const read = useAllProducts();
  return useMemo(
    () =>
      read.state === 'ready'
        ? { ...read, data: { items: read.data.items.filter(({ state }) => state !== 'archived') } }
        : read,
    [read],
  );
}

/** The key in the address of a product's screen. A filter of another screen is no product that is open. */
export function productKeyOf(screen: ScreenInfo | null, raw: RawParams): string | null {
  const isIn = screen?.addresses.some((address) => address.startsWith('/p/[product]')) === true;
  return isIn && typeof raw.product === 'string' ? raw.product : null;
}
