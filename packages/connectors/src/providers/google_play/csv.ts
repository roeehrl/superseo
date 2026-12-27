/**
 * The monthly files of Play Console: CSV in UTF-16, whose columns are found by their name. Google advises
 * against relying on their number.
 *
 * https://support.google.com/googleplay/android-developer/answer/6135870
 */
import { ConnectorError } from '../../core/errors.ts';
import { provider } from './account.ts';

function decode(bytes: Uint8Array): string {
  const [first, second] = bytes;
  const encoding =
    first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8';
  // It takes the mark at the beginning away.
  return new TextDecoder(encoding).decode(bytes);
}

/** RFC 4180: a cell in quotes may hold commas, line ends, and a quote written twice. */
function cellsOf(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;
  const endRow = () => {
    row.push(cell);
    cell = '';
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };
  for (let at = 0; at < text.length; at += 1) {
    const letter = text[at] as string;
    if (isQuoted) {
      if (letter !== '"') cell += letter;
      else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else isQuoted = false;
    } else if (letter === '"') isQuoted = true;
    else if (letter === ',') {
      row.push(cell);
      cell = '';
    } else if (letter === '\n') endRow();
    else if (letter !== '\r') cell += letter;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const wrong = (problem: string) =>
  new ConnectorError('unexpected_answer', `The report of Google Play is not as expected: ${problem}`, {
    provider,
  });

export interface Row {
  /** The text of a cell, or null when it is empty. */
  text(...names: string[]): string | null;
  /** A number, or null when there is none. */
  number(...names: string[]): number | null;
  /** A whole number that has to be there. */
  count(...names: string[]): number;
  /** A day that has to be there. */
  day(...names: string[]): string;
}

/** `needs` are the columns without which the file means nothing, each with its other names. */
export function readRows(bytes: Uint8Array, needs: readonly (readonly string[])[]): Row[] {
  const [head, ...rows] = cellsOf(decode(bytes));
  if (head === undefined) throw wrong('it is empty');
  const columns = head.map(plain);
  const indexOf = (names: readonly string[]) => columns.findIndex((name) => names.map(plain).includes(name));
  for (const names of needs) if (indexOf(names) < 0) throw wrong(`the column ${names[0]} is gone`);
  return rows.map((cells, index) => {
    const text = (...names: string[]) => cells[indexOf(names)]?.trim() || null;
    const bad = (names: string[]) => wrong(`row ${index + 1} has no good ${names[0]}`);
    const number = (...names: string[]) => {
      const found = text(...names);
      if (found === null || /^n\/?a$/i.test(found)) return null;
      const value = Number(found.replaceAll(',', ''));
      if (!Number.isFinite(value)) throw bad(names);
      return value;
    };
    return {
      text,
      number,
      count(...names) {
        const value = number(...names);
        if (value === null || !Number.isInteger(value) || value < 0) throw bad(names);
        return value;
      },
      day(...names) {
        const value = text(...names) ?? '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw bad(names);
        return value;
      },
    };
  });
}
