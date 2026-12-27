/** What the agent types share: reading records through the kit, and the shapes that stand in several results. */

import { idSchema } from '@superseo/api-contract/primitives';
import type { MainOperationName } from '@superseo/api-contract/registry';
import { z } from 'zod';
import type { OutsideBlock, Quote, Reference, RunKit } from '../define.ts';
import { quoteSchema } from '../define.ts';

export type Row = Readonly<Record<string, unknown>>;

export const productTypeSchema = z.enum([
  'store_app',
  'browser_extension',
  'desktop_plugin',
  'open_source',
  'appliance',
  'business_platform',
]);
export const surfaceSchema = z.enum([
  'search',
  'answers',
  'stores',
  'oss',
  'communities',
  'outreach',
  'measure',
  'knowledge',
]);
export const routeSchema = z.enum(['api', 'browser', 'by_hand', 'pull_request']);
export const textTierSchema = z.enum(['brief_only', 'assisted_draft', 'draft_ok']);
export const leadKindSchema = z.enum([
  'buyer',
  'partner',
  'editor',
  'creator',
  'reviewer',
  'curator',
  'maintainer',
  'contributor',
]);
export const shareSchema = z.number().min(0).max(1);
/** A claim that a draft makes about the product, with the fact it rests on. */
export const claimSchema = z.strictObject({ claim: z.string(), fact_id: idSchema });
/** A claim that was left out because no confirmed fact holds it. */
export const leftOutSchema = z.strictObject({ claim: z.string(), why: z.string() });

export const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const textOf = (row: Row | null | undefined, name: string): string | null => {
  const value = row?.[name];
  return typeof value === 'string' && value !== '' ? value : null;
};
export const numberOf = (row: Row | null | undefined, name: string): number | null => {
  const value = Number(row?.[name] ?? Number.NaN);
  return Number.isFinite(value) ? value : null;
};
export const rowOf = (row: Row | null | undefined, name: string): Row | null => {
  const value = row?.[name];
  return isRow(value) ? value : null;
};
/** The rows of a list, also of one that stands under a name inside a record. */
export function rowsOf(data: unknown, name = 'items'): Row[] {
  const list = Array.isArray(data) ? data : isRow(data) ? data[name] : [];
  return Array.isArray(list) ? list.filter(isRow) : [];
}

export interface Read {
  readonly data: Row;
  /** What the answer held from outside. */
  readonly outside: readonly OutsideBlock[];
}

/** One read. Null where it was refused: a definition goes on with what it has, and the trace holds the reason. */
export async function read(kit: RunKit, operation: MainOperationName, input: Row): Promise<Read | null> {
  const answer = await kit.call(operation, input);
  if (answer.status !== 'ok' || !isRow(answer.data)) return null;
  return {
    data: answer.data,
    outside: (answer.outside ?? []).map(({ from, source, read_at, text }) => ({
      from,
      source,
      read_at,
      text,
    })),
  };
}

/**
 * A list over all its pages. What takes it for everything there is, such as "nothing is answered twice", reads it here
 * and never one page. `most` is for a list that only fills a prompt.
 */
export async function readWhole(
  kit: RunKit,
  operation: MainOperationName,
  input: Row,
  most = Number.POSITIVE_INFINITY,
): Promise<Read & { readonly data: { readonly items: readonly Row[] } }> {
  const items: Row[] = [];
  const outside: OutsideBlock[] = [];
  let cursor: string | null = null;
  do {
    const got: Read | null = await read(kit, operation, {
      ...input,
      limit: 100,
      ...(cursor === null ? {} : { cursor }),
    });
    items.push(...rowsOf(got?.data));
    outside.push(...(got?.outside ?? []));
    cursor = textOf(got?.data, 'next_cursor');
  } while (cursor !== null && items.length < most);
  return { data: { items }, outside };
}

/** The rows of a list over all its pages. */
export const readAll = async (...of: Parameters<typeof readWhole>): Promise<readonly Row[]> =>
  (await readWhole(...of)).data.items;

const longestReference = 24_000;

/**
 * A record as a block of layer 9. What it quotes from outside is taken out of the text and stands with it as a
 * quote, which the engine fences. Null and empty fields are left out, which keeps the block short.
 */
export function referenceOf(
  title: string,
  given: Read | Row | null | undefined,
  only?: readonly string[],
): Reference[] {
  if (given === null || given === undefined) return [];
  const isRead = 'data' in given && Array.isArray(given.outside);
  const { data, outside } = isRead ? (given as Read) : { data: given as Row, outside: [] };
  const quotes: Quote[] = outside.map(({ text, ...rest }) => ({ ...rest, quote: text }));
  const lifted = (value: unknown): unknown => {
    const quote = quoteSchema.safeParse(value);
    if (quote.success) {
      quotes.push(quote.data);
      return `quoted below, from ${quote.data.source}`;
    }
    if (Array.isArray(value)) return value.map(lifted);
    if (!isRow(value)) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, held]) => held !== null && held !== '' && !(Array.isArray(held) && held.length === 0))
        .map(([name, held]) => [name, lifted(held)]),
    );
  };
  const shown =
    only === undefined ? data : Object.fromEntries(only.map((name) => [name, data[name] ?? null]));
  const text = JSON.stringify(lifted(shown), null, 1);
  const cut =
    text.length <= longestReference
      ? text
      : `${text.slice(0, longestReference)}\n[cut: the rest was not read]`;
  return [{ title, text: cut, ...(quotes.length === 0 ? {} : { quotes }) }];
}

/** The facts a text may state and the entries it must not touch, as every writer and reader of texts gets them. */
export async function factsFor(
  kit: RunKit,
  productId: string | null,
  /** The Listener writes nothing, and does not hold the never-say list. */
  hasNeverSay = true,
): Promise<{ references: Reference[]; factIds: ReadonlySet<string> }> {
  const scope = productId === null ? {} : { product_id: productId };
  const rows = await readAll(kit, 'fact.list', { ...scope, states: ['confirmed'] });
  const never = hasNeverSay
    ? await readAll(kit, 'fact.never_say_list', { ...scope, states: ['confirmed'] })
    : [];
  const line = (row: Row) =>
    `- ${row.id}: ${row.statement}${row.is_public === false ? ' (true, and not to be said)' : ''}${textOf(row, 'valid_until') === null ? '' : ` (holds until ${row.valid_until})`}`;
  const list = (lines: readonly string[]) => (lines.length === 0 ? 'None.' : lines.join('\n'));
  return {
    references: [
      { title: 'The fact sheet', text: list(rows.map(line)) },
      ...(hasNeverSay
        ? [
            {
              title: 'The never-say list',
              text: list(
                never.map(
                  (row) =>
                    `- ${row.kind}: ${row.value}${textOf(row, 'reason') === null ? '' : ` (${row.reason})`}`,
                ),
              ),
            },
          ]
        : []),
    ],
    factIds: new Set(
      rows.flatMap((row) => (row.is_public === false || typeof row.id !== 'string' ? [] : [row.id])),
    ),
  };
}

/** What code finds in the claims of a text: each names a public fact of the sheet that was read. */
export const claimProblems = (
  claims: readonly z.infer<typeof claimSchema>[],
  factIds: ReadonlySet<string>,
): string[] =>
  claims
    .filter(({ fact_id }) => !factIds.has(fact_id))
    .map(({ claim, fact_id }) => `The claim "${claim}" names ${fact_id}, which is no public confirmed fact.`);

/** Whether words stand in a text, whatever the spaces, the quotation marks and the fence did to them. */
export function standsIn(words: string, text: string): boolean {
  const bare = (of: string) =>
    of
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return bare(words) !== '' && ` ${bare(text)} `.includes(` ${bare(words)} `);
}

/** Dates of the events are the only clock that the code of a definition has. */
export const daysFrom = (at: string, days: number): string =>
  new Date(Date.parse(at) + days * 86_400_000).toISOString();
