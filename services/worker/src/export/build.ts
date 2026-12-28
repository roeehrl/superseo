/** The bytes of an export, a page of rows at a time, so that no export has to fit in memory. */
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { GiveUpError } from '../define.ts';
import type { Shows } from './level.ts';
import { isExported } from './records.ts';

const pageRows = 1000;
const times = ['at', 'sampled_at', 'day', 'created_at'] as const;

export interface ExportRequest {
  readonly records: readonly string[];
  readonly from?: string | null | undefined;
  readonly to?: string | null | undefined;
  readonly product_id?: string | null | undefined;
  readonly only?: RawBuilder<boolean> | undefined;
}

/** Runs one short transaction that reads as the export's organization. */
export type ReadPage = <Result>(work: (trx: Trx) => Promise<Result>) => Promise<Result>;

interface Shape {
  readonly table: string;
  readonly columns: readonly string[];
  /** Its own columns that make a row one of its kind. */
  readonly key: readonly string[];
  /** The column that its window goes by. */
  readonly time: string | null;
}

async function shapeOf(read: ReadPage, table: string, shows: Shows): Promise<Shape> {
  const { rows } = await read((trx) =>
    sql<{ name: string; is_key: boolean }>`
      select a.attname as name, coalesce(a.attnum = any (i.indkey), false) as is_key
      from pg_attribute a left join pg_index i on i.indrelid = a.attrelid and i.indisprimary
      where a.attrelid = ${`public.${table}`}::regclass and a.attnum > 0 and not a.attisdropped
        and a.atttypid not in ('bytea'::regtype, 'tsvector'::regtype)
      order by a.attnum`.execute(trx),
  );
  const columns = rows.map(({ name }) => name).filter((name) => isExported(table, name, shows));
  return {
    table,
    columns,
    key: rows.filter(({ is_key }) => is_key).map(({ name }) => name),
    time: times.find((name) => columns.includes(name)) ?? null,
  };
}

/** The rows of one kind of record, each as the JSON of its columns in their order. */
async function* rowsOf(read: ReadPage, shape: Shape, want: ExportRequest): AsyncGenerator<string[]> {
  const { table, columns, key, time } = shape;
  const about = want.product_id ?? null;
  const product = table === 'products' ? 'id' : columns.includes('product_id') ? 'product_id' : null;
  const names = sql.join(columns.map((name) => sql`t.${sql.ref(name)}`));
  const keys = sql.join(key.map((name) => sql`t.${sql.ref(name)}`));
  const where: RawBuilder<unknown>[] = [
    ...(want.only === undefined ? [] : [want.only]),
    ...(about !== null && product !== null ? [sql`t.${sql.ref(product)} = ${about}`] : []),
    ...(want.from != null && time !== null
      ? [sql`t.${sql.ref(time)} >= ${want.from}::date::timestamp at time zone 'UTC'`]
      : []),
    ...(want.to != null && time !== null
      ? [sql`t.${sql.ref(time)} < (${want.to}::date + 1)::timestamp at time zone 'UTC'`]
      : []),
  ];
  let after: string | null = null;
  for (;;) {
    // The key of the last row goes back as text, so that no time loses its microseconds on the way.
    const from: string | null = after;
    const conditions: RawBuilder<unknown>[] =
      from === null
        ? where
        : [
            ...where,
            sql`(${keys}) > (select ${sql.join(key.map((name) => sql`k.${sql.ref(name)}`))}
              from jsonb_populate_record(null::${sql.table(table)}, ${from}::jsonb) k)`,
          ];
    const filter: RawBuilder<unknown> =
      conditions.length === 0 ? sql`true` : sql.join(conditions, sql` and `);
    const { rows } = await read((trx) =>
      sql<{ row: string; key: string }>`
        select (select row_to_json(x) from (select ${names}) x)::text as row,
          (select row_to_json(x) from (select ${keys}) x)::text as key
        from ${sql.table(table)} t where ${filter} order by ${keys} limit ${pageRows}`.execute(trx),
    );
    if (rows.length > 0) yield rows.map(({ row }) => row);
    if (rows.length < pageRows) return;
    after = rows.at(-1)?.key ?? null;
  }
}

/** One document: `{ "exported_at", "organization_id", "from", "to", "records": { "<table>": [ ... ] } }`. */
async function* asJson(
  read: ReadPage,
  shapes: readonly Shape[],
  want: ExportRequest,
  about: { orgId: string | null; now: Date },
): AsyncGenerator<string> {
  const head = JSON.stringify({
    exported_at: about.now.toISOString(),
    organization_id: about.orgId,
    product_id: want.product_id ?? null,
    from: want.from ?? null,
    to: want.to ?? null,
  });
  yield `${head.slice(0, -1)},"records":{`;
  for (const [n, shape] of shapes.entries()) {
    yield `${n === 0 ? '' : ','}\n"${shape.table}":[`;
    let first = true;
    for await (const rows of rowsOf(read, shape, want)) {
      yield `${first ? '\n' : ',\n'}${rows.join(',\n')}`;
      first = false;
    }
    yield ']';
  }
  yield '\n}}\n';
}

/** One JSON object per line: `{"table":"<table>","row":{...}}`. Preserves multi-table exports unambiguously. */
async function* asJsonl(
  read: ReadPage,
  shapes: readonly Shape[],
  want: ExportRequest,
): AsyncGenerator<string> {
  for (const shape of shapes) {
    for await (const rows of rowsOf(read, shape, want)) {
      yield `${rows.map((row) => `{"table":${JSON.stringify(shape.table)},"row":${row}}`).join('\n')}\n`;
    }
  }
}

/** RFC 4180. A text that a spreadsheet would run as a formula gets a quote in front. */
export function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

async function* asCsv(read: ReadPage, shape: Shape, want: ExportRequest): AsyncGenerator<string> {
  yield `${shape.columns.map(csvField).join(',')}\r\n`;
  for await (const rows of rowsOf(read, shape, want)) {
    yield rows
      .map((text) => {
        const row = JSON.parse(text) as Record<string, unknown>;
        return `${shape.columns.map((name) => csvField(row[name])).join(',')}\r\n`;
      })
      .join('');
  }
}

export async function buildExport(
  read: ReadPage,
  want: ExportRequest,
  about: {
    readonly orgId: string | null;
    readonly contentType: string;
    readonly now: Date;
    readonly shows: Shows;
  },
): Promise<AsyncIterable<Uint8Array>> {
  const shapes = await Promise.all(
    [...new Set(want.records)].map((table) => shapeOf(read, table, about.shows)),
  );
  const [only] = shapes;
  let parts: AsyncGenerator<string>;
  if (about.contentType === 'application/json') parts = asJson(read, shapes, want, about);
  else if (about.contentType === 'application/x-ndjson') parts = asJsonl(read, shapes, want);
  else if (about.contentType === 'text/csv') {
    if (only === undefined || shapes.length !== 1) {
      throw new GiveUpError('A CSV file holds one kind of record');
    }
    parts = asCsv(read, only, want);
  } else throw new GiveUpError(`No export is made as ${about.contentType}`);
  return encoded(parts);
}

async function* encoded(parts: AsyncIterable<string>): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  for await (const part of parts) yield encoder.encode(part);
}
