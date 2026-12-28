/** Reading a schema as a tree, and a value along its schema. */
import type { z } from 'zod';
import { type FieldTag, fieldTag } from './tags.ts';

type Schema = z.core.$ZodType;
type Def = z.core.$ZodTypes['_zod']['def'];

const defOf = (schema: Schema): Def => (schema as z.core.$ZodTypes)._zod.def;

/** The schema inside a wrapper such as optional, nullable or default. Undefined when it is no wrapper. */
function innerOf(def: Def): Schema | undefined {
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
    case 'success':
      return def.innerType;
    case 'lazy':
      return def.getter();
    case 'pipe':
      return def.out;
    default:
      return undefined;
  }
}

/** The schema without its wrappers. */
export function unwrapped(schema: Schema): Schema {
  const inner = innerOf(defOf(schema));
  return inner === undefined ? schema : unwrapped(inner);
}

export interface SchemaNode {
  readonly schema: Schema;
  readonly def: Def;
  readonly path: readonly string[];
  readonly tag: FieldTag | undefined;
}

/** Calls `visit` for a schema and for all it is made of. A schema that holds itself is entered once. */
export function walkSchema(schema: Schema, visit: (node: SchemaNode) => void): void {
  const entered = new Set<Schema>();
  const go = (at: Schema, path: readonly string[]): void => {
    const def = defOf(at);
    visit({ schema: at, def, path, tag: fieldTag(at) });
    if (entered.has(at)) return;
    entered.add(at);
    const inner = innerOf(def);
    if (inner !== undefined) {
      go(inner, path);
      return;
    }
    for (const [key, part] of partsOf(def)) go(part, key === null ? path : [...path, key]);
  };
  go(schema, []);
}

function partsOf(def: Def): [string | null, Schema][] {
  switch (def.type) {
    case 'object':
      return Object.entries(def.shape);
    case 'array':
      return [['[]', def.element]];
    case 'tuple':
      return def.items.map((item, index) => [String(index), item]);
    case 'record':
    case 'map':
      return [['{}', def.valueType]];
    case 'union':
      return def.options.map((option) => [null, option]);
    case 'intersection':
      return [
        [null, def.left],
        [null, def.right],
      ];
    default:
      return [];
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Returned by `change` to leave a value out of its record. */
export const leaveOut: unique symbol = Symbol('leave out');

/**
 * A copy of `value` in which each marked field went through `change`. `parent` is the record that holds the
 * field. A value that `change` returns as it was is entered too.
 */
export function mapTagged(
  schema: Schema,
  value: unknown,
  change: (tag: FieldTag, value: unknown, parent: Readonly<Record<string, unknown>>) => unknown,
  parent: Readonly<Record<string, unknown>> = {},
): unknown {
  if (value === undefined || value === null) return value;
  const tag = fieldTag(schema);
  if (tag !== undefined) {
    const changed = change(tag, value, parent);
    if (changed !== value) return changed;
  }
  const def = defOf(schema);
  const inner = innerOf(def);
  if (inner !== undefined) return mapTagged(inner, value, change, parent);
  switch (def.type) {
    case 'object': {
      if (!isRecord(value)) return value;
      const copy: Record<string, unknown> = {};
      for (const [key, held] of Object.entries(value)) {
        const field = def.shape[key];
        const mapped = field === undefined ? held : mapTagged(field, held, change, value);
        if (mapped !== leaveOut) copy[key] = mapped;
      }
      return copy;
    }
    case 'array':
      return Array.isArray(value) ? value.map((item) => mapTagged(def.element, item, change, parent)) : value;
    case 'tuple':
      return Array.isArray(value)
        ? value.map((item, index) => {
            const part = def.items[index];
            return part === undefined ? item : mapTagged(part, item, change, parent);
          })
        : value;
    case 'record':
      return isRecord(value)
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, mapTagged(def.valueType, item, change, value)]),
          )
        : value;
    case 'union': {
      const fitting = def.options.find((option) => (option as z.ZodType).safeParse(value).success);
      return fitting === undefined ? value : mapTagged(fitting, value, change, parent);
    }
    case 'intersection':
      return mapTagged(def.right, mapTagged(def.left, value, change, parent), change, parent);
    default:
      return value;
  }
}

/** The value as JSON holds it: a Date becomes ISO 8601 text, and a field that is undefined is left out. */
export function wire(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(wire);
  if (ArrayBuffer.isView(value)) throw new Error('Bytes have no place in an answer');
  if (!isRecord(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const [key, held] of Object.entries(value)) if (held !== undefined) copy[key] = wire(held);
  return copy;
}
