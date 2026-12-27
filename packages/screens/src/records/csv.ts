/** Formula-safe RFC-4180 CSV serialization. */

export type CsvCell = string | number | boolean | null | undefined;

export interface CsvOptions {
  /** Row separator. Defaults to `'\n'`. */
  readonly lineEnding?: '\n' | '\r\n';
  /** Quote every cell even when it has no comma, quote, or newline. */
  readonly quoteAll?: boolean;
}

function formatCell(value: CsvCell, quoteAll: boolean): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return quoteAll || /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: readonly (readonly CsvCell[])[], options: CsvOptions = {}): string {
  const { lineEnding = '\n', quoteAll = false } = options;
  return rows.map((row) => row.map((cell) => formatCell(cell, quoteAll)).join(',')).join(lineEnding);
}
