/** What a run knows of an item before it reads, and what it makes of it afterwards. Chapter 16 sections 5.1 and 5.4. */
import type { WriteContext } from '@superseo/api/context';
import { findItem, type ItemRow, readSources, supportOf } from '@superseo/api/domain/knowledge/item';
import { RefusedError } from '@superseo/api-contract/ops';
import {
  type KnowledgeContent,
  type KnowledgeSource,
  knowledgeContentSchema,
} from '@superseo/api-contract/ops/main/knowledge';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { joined, strengthOf } from './sources.ts';

export interface Known {
  readonly item: ItemRow;
  readonly sources: readonly KnowledgeSource[];
}

/** Null where it is gone. */
export async function readItem(ctx: JobContext, id: string): Promise<Known | null> {
  return ctx.asPlatform(async (call) => knownIn(contextFor(call, ctx), id));
}
export async function knownIn(ctx: WriteContext, id: string): Promise<Known | null> {
  try {
    const item = await findItem(ctx, id);
    const own = (await readSources(ctx, [id])).get(id) ?? [];
    return { item, sources: own.map(({ id: _, ...source }) => source) };
  } catch (error) {
    if (error instanceof RefusedError && error.refusal.reason === 'not_found') return null;
    throw error;
  }
}

/** The item for a prompt: what a page can prove or disprove, and nothing of how it is kept. */
export const sayItem = ({
  id,
  kind,
  title,
  statement,
  works_when,
  fails_when,
  surface,
  effective_on,
  last_verified_at,
}: ItemRow): string =>
  [
    `id: ${id}`,
    `kind: ${kind}`,
    `surface: ${surface}`,
    `title: ${title}`,
    `statement: ${statement}`,
    ...(works_when === '' ? [] : [`works when: ${works_when}`]),
    ...(fails_when === '' ? [] : [`fails when: ${fails_when}`]),
    ...(effective_on === null ? [] : [`takes effect on: ${effective_on}`]),
    `last verified: ${last_verified_at?.toISOString().slice(0, 10) ?? 'never'}`,
  ].join('\n');

/** How often an item is read again (16 section 5.4). */
export const verifyDays = { limits_or_rules: 60, tactic: 90, yearly_report: 180 } as const;
export const paceSchema = z.enum(['limits_or_rules', 'tactic', 'yearly_report']);

/** The words of an item that a run may write anew. How strong it is follows from its sources, by code. */
export const wordsSchema = z.object({
  title: z.string().nullable(),
  summary: z.string().nullable(),
  statement: z.string().nullable(),
  works_when: z.string().nullable(),
  fails_when: z.string().nullable(),
  mechanism: z.string().nullable(),
  effective_on: z.string().nullable(),
  confidence: z.enum(['high', 'medium', 'low']).nullable(),
});
export type Words = z.infer<typeof wordsSchema>;
export const howToEdit =
  '- new_words: only the fields that have to change, each whole, and null for every other. The summary is one or two sentences. effective_on is the day of a dated change, as 2027-01-31.';

/** The edit of an item, or null where it would say what the item says already, or does not fit an item. */
export function editOf(
  { item, sources }: Known,
  words: Words,
  read: readonly KnowledgeSource[],
): { values: Partial<KnowledgeContent>; sources: KnowledgeSource[] } | null {
  const given = Object.fromEntries(
    Object.entries(words).filter(
      ([field, value]) =>
        value !== null &&
        !(field === 'effective_on' && item.kind !== 'dated_change') &&
        value !== item[field as keyof Words],
    ),
  );
  const values = knowledgeContentSchema.partial().safeParse(given);
  if (!values.success || Object.keys(values.data).length === 0) return null;
  const all = joined(sources, read);
  const evidence_strength = strengthOf(all);
  return {
    // A key that is not given is left out: `undefined` would be a change too.
    values: {
      ...(Object.fromEntries(
        Object.entries(values.data).filter(([, value]) => value !== undefined),
      ) as Partial<KnowledgeContent>),
      ...(evidence_strength === item.evidence_strength ? {} : { evidence_strength }),
    },
    sources: all,
  };
}

/** "Three or more" is where results are of several organizations (16 section 9.5). */
const several = 3;
/** Results in aggregate speak against an item: of several organizations, and of more than speak for it. */
export async function isContradicted(call: PortCall<Trx>, ctx: JobContext, id: string): Promise<boolean> {
  const { supports, contradicts } = (await supportOf(contextFor(call, ctx), [id]))(id);
  return contradicts >= several && contradicts > supports;
}
