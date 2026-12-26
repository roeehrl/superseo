/**
 * The marks on a field of a schema that the pipeline acts on.
 *
 *   secret(z.string())                              taken out of logs, traces, audit rows and stored answers.
 *                                                   Never allowed in an output
 *   shownOnce(z.string())                           a value the person sees one time, such as a new token. It
 *                                                   is taken out of the answer before the answer is stored, so
 *                                                   the field is optional: a repeated call does not have it
 *   material({ subject, level }, schema)            the platform's own material (05 section 4)
 *
 * A mark is put on a copy, so a shared schema such as `idSchema` stays as it is.
 */
import { z } from 'zod';
import type { ObservabilityLevel, ObservabilitySubject } from '../manifest/guardrails.ts';
import { placeholderSchema } from '../primitives/answer.ts';

export interface MaterialRule {
  /** One subject, or all that `of` can answer. */
  readonly subject: ObservabilitySubject | readonly ObservabilitySubject[];
  /** The lowest level that sees the block (16 section 13.2). */
  readonly level: ObservabilityLevel;
  /**
   * Reads the record that holds the block, and answers its subject, or null for a block that is the
   * organization's own and always shown. Needed for more than one subject.
   */
  readonly of?: (record: Readonly<Record<string, unknown>>) => ObservabilitySubject | null;
}

export type FieldTag =
  | { readonly kind: 'secret' }
  | { readonly kind: 'shown_once' }
  | { readonly kind: 'material'; readonly rule: MaterialRule };

const tags = new WeakMap<z.core.$ZodType, FieldTag>();

function marked<Schema extends z.ZodType>(schema: Schema, tag: FieldTag): Schema {
  const copy = schema.clone();
  tags.set(copy, tag);
  return copy;
}

export const secret = <Schema extends z.ZodType>(schema: Schema): Schema =>
  marked(schema, { kind: 'secret' });

export const shownOnce = <Schema extends z.ZodType>(schema: Schema): z.ZodOptional<Schema> =>
  marked(schema.optional(), { kind: 'shown_once' });

/**
 * A block of the platform's own material. Below its level the block is replaced, in its place, by
 * `{ subject, level_needed }`, and the answer's `placeholder` lists it. Handlers return the block itself.
 */
export function material<Schema extends z.ZodType>(
  rule: MaterialRule,
  schema: Schema,
): z.ZodUnion<readonly [Schema, typeof placeholderSchema]> {
  if (Array.isArray(rule.subject) && rule.of === undefined) {
    throw new Error('A block of more than one subject needs `of`');
  }
  return marked(z.union([schema, placeholderSchema]), { kind: 'material', rule });
}

export const fieldTag = (schema: z.core.$ZodType): FieldTag | undefined => tags.get(schema);
