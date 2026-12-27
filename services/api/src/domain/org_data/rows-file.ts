/**
 * A READ that returns its rows as a file: `metric.export`, `placement.export` and `sample.source_export`.
 * Chapter 20 sections 3 and 5. The contract answers `rowsFileSchema`, and the handler
 *
 *   const rows = await query.limit(mostRowsInFile + 1).execute();
 *   return rowsAsFile(ctx, { name: 'placements', format: input.format, columns: [
 *     { key: 'url', of: (row) => row.url },
 *     { key: 'posted_at', of: (row) => row.posted_at },
 *   ], rows });
 *
 * A READ leaves no row, so this file is not in `files`: the bytes stand under a key of the organization that is
 * made of the caller and the content, and the answer has the short-lived address. What is kept for 7 days and
 * listed is an export (`org.export_start`).
 */
import { createHash } from 'node:crypto';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { RowsFile, RowsFormat } from '@superseo/api-contract/ops/main/file';
import { orgFileKey } from '@superseo/api-contract/ports';
import type { ReadContext } from '../../context.ts';
import { addressSeconds } from '../../files/index.ts';
import { callerKey } from '../../pipeline/who.ts';

/** The most rows of one such file. It is made while the caller waits, so it has an end. */
export const mostRowsInFile = 20_000;

/** The area of the file store that holds them: `org/<id>/read/<hash>`. */
export const readFilesArea = 'read';

export type CellValue =
  | string
  | number
  | bigint
  | boolean
  | Date
  | null
  | undefined
  | readonly unknown[]
  | { readonly [key: string]: unknown };

export interface FileColumn<Row> {
  /** The heading in a CSV, and the field in JSON. In snake_case. */
  readonly key: string;
  readonly of: (row: Row) => CellValue;
}

export interface RowsToFile<Row> {
  /** Without its ending, such as "placements". The day is added. */
  readonly name: string;
  readonly format: RowsFormat;
  readonly columns: readonly FileColumn<Row>[];
  /** Read at most `mostRowsInFile + 1` of them. */
  readonly rows: readonly Row[];
}

const contentTypes: Readonly<Record<RowsFormat, string>> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json',
};

/** A spreadsheet runs a text that begins with one of these as a formula, so it gets a quote before it. */
const formula = /^[=+\-@\t\r]/;

function csvCell(value: CellValue): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (value instanceof Date) text = value.toISOString();
  else if (typeof value === 'object') text = JSON.stringify(value);
  else if (typeof value === 'string') text = formula.test(value) ? `'${value}` : value;
  else text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The text of the file: RFC 4180, or one array of objects. */
export function writeRows<Row>({ format, columns, rows }: Omit<RowsToFile<Row>, 'name'>): string {
  if (format === 'json') {
    const plain = (value: CellValue) => (typeof value === 'bigint' ? Number(value) : (value ?? null));
    return JSON.stringify(
      rows.map((row) => Object.fromEntries(columns.map(({ key, of }) => [key, plain(of(row))]))),
    );
  }
  const lines = [
    columns.map(({ key }) => key),
    ...rows.map((row) => columns.map(({ of }) => csvCell(of(row)))),
  ];
  return lines.map((cells) => `${cells.join(',')}\r\n`).join('');
}

export async function rowsAsFile<Row>(ctx: ReadContext, file: RowsToFile<Row>): Promise<Wire<RowsFile>> {
  const { format, rows } = file;
  if (rows.length > mostRowsInFile) {
    throw refuse.limit(
      `One file holds at most ${mostRowsInFile} rows. Narrow the filter, or take everything out with an export.`,
    );
  }
  const body = Buffer.from(writeRows(file), 'utf8');
  // Another caller has another key, and other content too, so a link always gives what its answer described.
  const hash = createHash('sha256')
    .update(`${callerKey(ctx.caller)}\n${format}\n`)
    .update(body)
    .digest('hex');
  const key = orgFileKey(ctx.orgId, readFilesArea, `${hash}.${format}`);
  const name = `${file.name}-${ctx.now.toISOString().slice(0, 10)}.${format}`;
  const content_type = contentTypes[format];
  const stored = await ctx.files.put({ key, body, content_type });
  const as = { name, lasts_seconds: addressSeconds, caller: callerKey(ctx.caller) };
  return {
    name,
    content_type,
    size_bytes: stored.size_bytes,
    row_count: rows.length,
    link: await ctx.files.downloadLink(key, as),
    link_expires_at: new Date(ctx.now.getTime() + addressSeconds * 1000),
  };
}
