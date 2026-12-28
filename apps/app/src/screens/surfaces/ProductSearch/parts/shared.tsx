/** Local helpers for ProductSearch so it stays self-contained. */
import { Reading } from '@superseo/screens/answer';
import { useHold } from '@superseo/screens/define';
import type { OutsideText } from '@superseo/screens/records';
import { type Product, useAllProducts } from '@superseo/screens/shell';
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

const dayMs = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function fallbackRange(window: string, nowMs: number): { from: string; to: string } | null {
  const days = window === '3m' ? 90 : window === '16m' ? 487 : null;
  if (days === null) return null;
  const endMs = nowMs - dayMs;
  return { from: isoDay(endMs - (days - 1) * dayMs), to: isoDay(endMs) };
}

/** Preserve 3m/16m as an explicit `from..to` pair for screens accepting `twoDates` (ProductNumbers, NumberLineage). */
export function toScreenWindow(
  window: string,
  range: { readonly from: string; readonly to: string } | null,
  nowMs: number,
): '28d' | 'prev' | '6w' | `${string}..${string}` {
  if (window === '28d' || window === 'prev' || window === '6w') return window;
  if (isDatePair(window)) return `${window.slice(0, 10)}..${window.slice(11, 21)}`;
  if (/^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/.test(window)) return window as `${string}..${string}`;
  const exact = range ?? fallbackRange(window, nowMs);
  if (exact !== null) return `${exact.from}..${exact.to}`;
  return '28d';
}

/** Preserve 3m/16m as an explicit `from_to` pair for `metric.earned_link_list`. */
export function toMetricWindow(
  window: string,
  range: { readonly from: string; readonly to: string } | null,
  nowMs: number,
): '28d' | 'prev' | '6w' | `${string}_${string}` {
  if (window === '28d' || window === 'prev' || window === '6w') return window;
  if (isDatePair(window)) return window as `${string}_${string}`;
  if (/^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/.test(window)) {
    return `${window.slice(0, 10)}_${window.slice(12, 22)}`;
  }
  const exact = range ?? fallbackRange(window, nowMs);
  if (exact !== null) return `${exact.from}_${exact.to}`;
  return '28d';
}

/**
 * Parses the numbered query block emitted by `tellQueries` in `services/api/src/domain/metrics/search.ts`:
 * source `'What people typed...'` with newline-joined `1. <query>` lines (1-based `outside_line`).
 */
export function parseQueryLines(outside: readonly OutsideText[]): Map<number, OutsideText> {
  const map = new Map<number, OutsideText>();
  const block = outside.find((entry) => entry.source.startsWith('What people typed'));
  if (block === undefined) return map;
  for (const rawLine of block.text.split('\n')) {
    const match = /^(\d+)\.\s*(.+)$/.exec(rawLine.trim());
    if (match === null) continue;
    const lineNo = Number(match[1]);
    const text = match[2];
    if (Number.isInteger(lineNo) && text !== undefined && text !== '') {
      map.set(lineNo, { from: block.from, source: block.source, read_at: block.read_at, text });
    }
  }
  return map;
}
