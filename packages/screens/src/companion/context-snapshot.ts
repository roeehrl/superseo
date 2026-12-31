/**
 * Reads a compact, safe snapshot of the currently open screen from the page's own `AnchorRegistry`
 * (never from `chrome`, so Companion UI controls are never fed back as page content).
 */
import type { chatContextSchema } from '@superseo/api-contract/ops/main/chat';
import type { AnchorRegistry } from '@superseo/ui';
import type { z } from 'zod';
import type { ScreenInfo } from '../define/app.ts';
import type { CompanionAnchor } from './store.ts';

type ChatContext = z.infer<typeof chatContextSchema>;

const cut = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

export interface SnapshotInput {
  readonly screen: ScreenInfo | null;
  readonly address: string;
  readonly title: string;
  readonly productId: string | null;
  readonly anchor: CompanionAnchor | null;
  readonly viewId: string | null;
  readonly pageRegistry: AnchorRegistry | null;
}

export function snapshotCompanionContext({
  screen,
  address,
  title,
  productId,
  anchor,
  viewId,
  pageRegistry,
}: SnapshotInput): ChatContext {
  const headings: string[] = [];
  const fields: { label: string; value: string }[] = [];
  const tables: { label: string; columns: string[]; rows: string[][] }[] = [];

  if (pageRegistry !== null) {
    for (const one of pageRegistry.all()) {
      if (one.kind !== 'field' || fields.length >= 40) continue;
      const held = one.field();
      if (held === null) continue;
      fields.push({
        label: cut(one.label, 200),
        value: cut(held.value, 1_000),
      });
    }
    for (const reading of pageRegistry.read()) {
      if (reading.kind === 'text' && reading.text.trim() !== '' && headings.length < 30) {
        headings.push(cut(reading.text.trim(), 300));
      } else if (reading.kind === 'table' && tables.length < 8) {
        const { label, columns, rows } = reading.table;
        tables.push({
          label: cut(label, 200),
          columns: columns.slice(0, 15).map((c) => cut(c, 200)),
          rows: rows.slice(0, 30).map((r) => r.cells.slice(0, 15).map((cell) => cut(cell, 400))),
        });
      }
    }
  }

  const page =
    headings.length > 0 || fields.length > 0 || tables.length > 0
      ? {
          ...(headings.length > 0 ? { headings } : {}),
          ...(fields.length > 0 ? { fields } : {}),
          ...(tables.length > 0 ? { tables } : {}),
        }
      : undefined;

  return {
    ...(screen === null ? {} : { screen: cut(screen.name, 100) }),
    ...(address === '' ? {} : { address: cut(address, 1_000) }),
    ...(title === '' ? {} : { title: cut(title, 300) }),
    ...(productId === null ? {} : { product_id: productId }),
    ...(anchor === null ? {} : { anchor: { kind: anchor.kind, id: anchor.id, name: anchor.name } }),
    ...(viewId === null ? {} : { view_id: viewId }),
    ...(page === undefined ? {} : { page }),
  };
}
