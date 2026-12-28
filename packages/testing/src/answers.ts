/**
 * What a scripted answer has that its contract does not: a field that no route gives, and a value of another kind. A
 * test says only what matters to it, so a field that is left out is no mistake. One that is invented hides code that
 * reads what is never there.
 */
import { z } from 'zod';

type Schema = Readonly<Record<string, unknown>>;

const kindOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

/** Whether a value may stand where the schema says a kind. */
function isOfKind(value: unknown, { type, enum: among, const: only }: Schema): boolean {
  if (among !== undefined) return (among as readonly unknown[]).includes(value);
  if (only !== undefined) return only === value;
  if (type === undefined) return true;
  const kind = kindOf(value);
  return ([] as unknown[]).concat(type).some((one) => {
    if (one === 'integer') return Number.isInteger(value);
    return one === kind;
  });
}

function strange(value: unknown, schema: Schema, whole: Schema, path: string): string[] {
  if (value === undefined) return [];
  if (typeof schema.$ref === 'string') {
    const held = schema.$ref
      .split('/')
      .slice(1)
      .reduce<unknown>((at, name) => (at as Schema)[name], whole);
    return strange(value, held as Schema, whole, path);
  }
  const among = (schema.anyOf ?? schema.oneOf) as readonly Schema[] | undefined;
  if (among !== undefined) {
    const found = among
      .map((one) => strange(value, one, whole, path))
      .toSorted((a, b) => a.length - b.length);
    return found[0] ?? [];
  }
  if (!isOfKind(value, schema)) return [`${path} is ${JSON.stringify(value)}`];
  if (Array.isArray(value)) {
    return schema.items === undefined
      ? []
      : value.flatMap((item) => strange(item, schema.items as Schema, whole, `${path}[]`));
  }
  if (value === null || typeof value !== 'object') return [];
  const { properties, additionalProperties } = schema as {
    properties?: Schema;
    additionalProperties?: unknown;
  };
  if (properties === undefined && additionalProperties !== false) return [];
  return Object.entries(value).flatMap(([name, held]) => {
    const inner = properties?.[name] ?? (additionalProperties === false ? undefined : additionalProperties);
    if (inner === undefined) return [`${path}.${name}`];
    return typeof inner === 'object' ? strange(held, inner as Schema, whole, `${path}.${name}`) : [];
  });
}

/** Each strange place of an answer, by its path from `name`. Empty: a route could have given it, but for what is missing. */
export function strangeIn(data: unknown, output: z.ZodType, name: string): string[] {
  const schema = z.toJSONSchema(output, { unrepresentable: 'any' }) as Schema;
  return strange(data, schema, schema, name);
}
