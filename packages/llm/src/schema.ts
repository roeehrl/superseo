/** Shapes: what an answer must fit, how it is told to a model, and the check of what came back. */
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { z } from 'zod';
import type { JsonSchema } from './provider.ts';

export type Fit<Output> = { ok: true; value: Output } | { ok: false; error: string };

export interface OutputShape<Output = unknown> {
  readonly schema: JsonSchema;
  check(value: unknown): Fit<Output>;
}

/** The shape of a zod schema. A model writes the input side of it: a default may be left out. */
export function shapeOf<Output>(schema: z.ZodType<Output>): OutputShape<Output> {
  const { $schema: _dialect, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  return {
    schema: json as JsonSchema,
    check(value) {
      const result = schema.safeParse(value);
      return result.success
        ? { ok: true, value: result.data }
        : { ok: false, error: z.prettifyError(result.error) };
    },
  };
}

/** The shape of a JSON schema, for a request that was stored and is sent again. */
export function shapeOfJson(schema: JsonSchema): OutputShape {
  return { schema, check: (value) => checkJson(schema, value) };
}

const validators = new Map<string, ValidateFunction>();
const mostValidators = 500;

export function checkJson(schema: JsonSchema, value: unknown): Fit<unknown> {
  const key = JSON.stringify(schema);
  let validate = validators.get(key);
  if (validate === undefined) {
    const { $id: _id, $schema: _dialect, ...body } = schema;
    // One instance for one schema, so that what is dropped here is really gone.
    validate = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).compile(body);
    if (validators.size >= mostValidators) validators.delete(validators.keys().next().value as string);
    validators.set(key, validate);
  }
  if (validate(value)) return { ok: true, value };
  const errors = (validate.errors ?? []).slice(0, 10);
  return { ok: false, error: errors.map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`).join('\n') };
}

/** Reads the JSON of an answer. Some models put a fence around it although they were told not to. */
export function readJson(text: string): Fit<unknown> {
  const bare = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*)\n```$/, '$1');
  try {
    return { ok: true, value: JSON.parse(bare) };
  } catch (error) {
    return { ok: false, error: `The answer is not JSON: ${(error as Error).message}` };
  }
}

const isObject = (value: unknown): value is JsonSchema =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every schema inside a schema, itself first. */
export function* nodesOf(schema: JsonSchema): Generator<JsonSchema> {
  yield schema;
  for (const key of ['properties', '$defs', 'definitions', 'patternProperties']) {
    const group = schema[key];
    if (isObject(group)) for (const child of Object.values(group)) if (isObject(child)) yield* nodesOf(child);
  }
  for (const key of ['items', 'additionalProperties', 'not', 'propertyNames']) {
    const child = schema[key];
    if (isObject(child)) yield* nodesOf(child);
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
    const list = schema[key];
    if (Array.isArray(list)) for (const child of list) if (isObject(child)) yield* nodesOf(child);
  }
}

/** True where a definition uses itself, by whatever way round. */
export function isRecursive(schema: JsonSchema): boolean {
  const defs = { ...(schema.definitions as JsonSchema), ...(schema.$defs as JsonSchema) };
  const reaches = (from: JsonSchema, path: ReadonlySet<string>): boolean => {
    for (const node of nodesOf(from)) {
      if (typeof node.$ref !== 'string') continue;
      if (node.$ref === '#') return true;
      const name = node.$ref.split('/').at(-1) ?? '';
      if (path.has(name)) return true;
      const target = defs[name];
      if (isObject(target) && reaches(target, new Set([...path, name]))) return true;
    }
    return false;
  };
  const { $defs: _defs, definitions: _definitions, ...body } = schema;
  return reaches(body, new Set());
}

/** How a shape that a provider cannot hold a model to is asked for instead. The layer checks it either way. */
export function shapeInWords(schema: JsonSchema): string {
  return `Answer with one JSON value and nothing else: no fence and no text around it. It must fit this JSON Schema:\n${JSON.stringify(schema)}`;
}
