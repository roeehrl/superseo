/**
 * What a page says of itself when an agent looks. It is read from what the pieces publish and never from the
 * document, so a password, a chosen file and markup are not in it (D35, 18b section 4.6). The admin app gives the
 * names of its controls and nothing that stands on the page.
 */
import {
  pageContentLimit as contentLimit,
  type pageContentSchema,
} from '@superseo/api-contract/ops/main/gui';
import type { AnchorKind, AnchorRegistry, Box } from '@superseo/ui';
import type { z } from 'zod';
import type { Server } from '../define/types.ts';

export type PageContent = z.infer<typeof pageContentSchema>;
export type PageControls = Pick<PageContent, 'controls'>;
export type PagePlace = NonNullable<PageContent['controls'][number]['place']>;

const limits = {
  label: 200,
  controls: 500,
  fields: 200,
  value: 5000,
  texts: 300,
  text: 5000,
  tables: 20,
  columns: 50,
  rows: 200,
  cells: 50,
  cell: 1000,
  outside: 100,
} as const;

const cut = (text: string, length: number) => (text.length > length ? text.slice(0, length) : text);
const testIdOf = (testId: string | null) => (testId === null ? null : cut(testId, limits.label));
const within = (value: number) => Math.min(1, Math.max(0, value));

/** A place as fractions of the page. Null for what is not on it. */
export function placeOf(box: Box | null, page: Box | null): PagePlace | null {
  if (box === null || page === null || page.width <= 0 || page.height <= 0) return null;
  const start = (box.x - page.x) / page.width;
  const top = (box.y - page.y) / page.height;
  const end = start + box.width / page.width;
  const bottom = top + box.height / page.height;
  if (end < 0 || bottom < 0 || start > 1 || top > 1) return null;
  const x = within(start);
  const y = within(top);
  return { x, y, width: within(end) - x, height: within(bottom) - y };
}

const isControl = (kind: AnchorKind): kind is Exclude<AnchorKind, 'part'> => kind !== 'part';

async function controlsOf(anchors: AnchorRegistry, page: Box | null): Promise<PageContent['controls']> {
  const named = anchors.all().filter(({ kind, label }) => isControl(kind) && label !== '');
  return Promise.all(
    named.slice(0, limits.controls).map(async (one) => ({
      kind: one.kind as Exclude<AnchorKind, 'part'>,
      label: cut(one.label, limits.label),
      testid: testIdOf(one.testId),
      place: placeOf(await one.measure(), page),
    })),
  );
}

/** Takes from the end of the longest list until the whole is short enough to be heard. */
function fitted(content: PageContent): PageContent {
  let now = content;
  while (JSON.stringify(now).length > contentLimit) {
    const lists = [
      ...(['texts', 'outside', 'fields', 'controls'] as const).map((name) => ({
        size: JSON.stringify(now[name]).length,
        shorter: (): PageContent => ({ ...now, [name]: now[name].slice(0, now[name].length >> 1) }),
      })),
      ...now.tables.map((table, place) => ({
        size: JSON.stringify(table).length,
        shorter: (): PageContent => ({
          ...now,
          tables:
            table.rows.length === 0
              ? now.tables.filter((_, other) => other !== place)
              : now.tables.map((one, other) =>
                  other === place ? { ...one, rows: one.rows.slice(0, one.rows.length >> 1) } : one,
                ),
        }),
      })),
    ].toSorted((one, other) => other.size - one.size);
    now = lists[0]?.shorter() ?? now;
  }
  return now;
}

export interface LookedAt {
  readonly server: Server;
  readonly anchors: AnchorRegistry;
  /** Where the page is, in points of the window. */
  readonly page: Box | null;
  /** Its name, for what the page shows of the outside. */
  readonly screen: string;
  readonly at: string;
}

export async function lookAt({
  server,
  anchors,
  page,
  screen,
  at,
}: LookedAt): Promise<PageContent | PageControls> {
  const controls = await controlsOf(anchors, page);
  if (server === 'admin') return { controls };
  const readings = anchors.read();
  return fitted({
    controls,
    fields: anchors
      .all()
      .flatMap((one) => {
        const held = one.kind === 'field' ? one.field() : null;
        if (held === null) return [];
        return [
          {
            label: cut(one.label, limits.label),
            testid: testIdOf(one.testId),
            kind: held.kind,
            value: cut(held.value, limits.value),
          },
        ];
      })
      .slice(0, limits.fields),
    texts: readings
      .flatMap((one) =>
        one.kind === 'text' && one.text !== ''
          ? [{ testid: testIdOf(one.testId), text: cut(one.text, limits.text) }]
          : [],
      )
      .slice(0, limits.texts),
    tables: readings
      .flatMap((one) => (one.kind === 'table' ? [one.table] : []))
      .slice(0, limits.tables)
      .map(({ label, columns, rows }) => ({
        label: cut(label, limits.label),
        columns: columns.slice(0, limits.columns).map((column) => cut(column, limits.label)),
        rows: rows.slice(0, limits.rows).map(({ testId, cells }) => ({
          testid: testIdOf(testId),
          cells: cells.slice(0, limits.cells).map((cell) => cut(cell, limits.cell)),
        })),
      })),
    outside: readings
      .flatMap((one) =>
        one.kind === 'outside'
          ? [{ from: one.caption, source: screen, read_at: at, text: cut(one.text, limits.text) }]
          : [],
      )
      .slice(0, limits.outside),
  });
}
