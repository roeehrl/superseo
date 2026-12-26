/**
 * The address of an operation, made by one rule from its name and its effect.
 *
 *   READ            GET  /v1/<group>/<verb>?<field>=<value>
 *   WRITE, DANGER   POST /v1/<group>/<verb>   { input, idempotency_key, confirm }
 *
 * In a query a field that holds text is written as it is, and any other field as JSON: `limit=20`,
 * `states=["confirmed"]`. So a field is text or it is not: a union of text with something else is refused by
 * the contract test.
 */
import { z } from 'zod';
import { idempotencyKeySchema } from '../primitives/scalars.ts';
import type { Effect, OperationEntry } from '../registry/types.ts';
import { unwrapped } from './walk.ts';

export type Method = 'GET' | 'POST';

export const operationMethod = (effect: Effect): Method => (effect === 'READ' ? 'GET' : 'POST');

export function operationPath(entry: Pick<OperationEntry, 'group' | 'verb'>): string {
  return `/v1/${entry.group}/${entry.verb}`;
}

/** The body of a WRITE or a DANGER call. */
export interface CallBody<Input = unknown> {
  input: Input;
  idempotency_key: string;
  confirm?: boolean | undefined;
}

export function callBodySchema<Input extends z.ZodType>(input: Input, effect: 'WRITE' | 'DANGER') {
  const both = { input, idempotency_key: idempotencyKeySchema };
  return effect === 'DANGER'
    ? z.strictObject({ ...both, confirm: z.boolean().optional() })
    : z.strictObject(both);
}

/**
 * How long an answer an agent's token wants, and which part of one that was cut. They are headers, because the
 * query and the input hold the fields of the operation alone. Chapter 24 section 14.
 */
export const partHeader = 'x-superseo-part';
export const charactersHeader = 'x-superseo-characters';

/**
 * `1` on what the page asks for by itself: after an event, or because an agent showed something. It does not
 * count as a use of the person's session. Chapter 24 section 4.
 */
export const backgroundHeader = 'x-superseo-background';

/** Whether a field stands in a query as plain text. */
export function isTextField(field: z.core.$ZodType): boolean {
  const def = (unwrapped(field) as z.core.$ZodTypes)._zod.def;
  if (def.type === 'string' || def.type === 'template_literal') return true;
  if (def.type === 'enum') return Object.values(def.entries).every((value) => typeof value === 'string');
  return def.type === 'literal' && def.values.every((value) => typeof value === 'string');
}

/** The query of a READ call. It needs no schema, so a client can make it from the values alone. */
export function encodeQuery(input: Readonly<Record<string, unknown>>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(input)) {
    if (value === undefined) continue;
    query.append(name, typeof value === 'string' ? value : JSON.stringify(value));
  }
  return query.toString();
}

/** What a query says, ready for the input schema. A field that is not JSON is left as its text. */
export function decodeQuery(
  input: z.ZodObject,
  query: Readonly<Record<string, string | string[] | undefined>>,
): Record<string, unknown> {
  const decoded: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue;
    const field = input.shape[name];
    decoded[name] =
      typeof value !== 'string' || field === undefined || isTextField(field) ? value : fromJson(value);
  }
  return decoded;
}

function fromJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
