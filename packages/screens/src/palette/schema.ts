/**
 * A form for any operation, from its input schema (18b section 4.5). `planOf` says which field stands for each part
 * of the schema, and the form holds the input itself: what is not given is not there. The contract judges it.
 */
import type { JsonSchema } from '../call/print.ts';

export type FieldPlan =
  | { readonly kind: 'text'; readonly format: 'plain' | 'id' | 'url' | 'email'; readonly long: boolean }
  | { readonly kind: 'secret' }
  | { readonly kind: 'number' }
  | { readonly kind: 'yes_no' }
  | { readonly kind: 'date' }
  | { readonly kind: 'moment' }
  | { readonly kind: 'fixed'; readonly value: unknown }
  | { readonly kind: 'choice'; readonly values: readonly string[] }
  | {
      readonly kind: 'list';
      readonly item: FieldPlan;
      readonly minItems?: number;
      readonly maxItems?: number;
    }
  | { readonly kind: 'group'; readonly fields: readonly NamedPlan[] }
  | { readonly kind: 'pairs'; readonly names: readonly string[] | null; readonly value: FieldPlan }
  | {
      readonly kind: 'one_of';
      readonly options: readonly { readonly name: string; readonly plan: FieldPlan }[];
    }
  /** Null is an answer of its own here, and no missing one. */
  | { readonly kind: 'or_none'; readonly plan: FieldPlan }
  /** The contract takes any value there, so it is written as JSON. */
  | { readonly kind: 'any' };

export interface NamedPlan {
  readonly name: string;
  readonly needed: boolean;
  readonly plan: FieldPlan;
}

/** Text of more than this is written in several lines. */
const oneLine = 300;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `product_id` is "Product id". The names of an input are the same in every language, as an operation's is. */
export const labelOf = (name: string): string => {
  const words = name.replaceAll('_', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** What tells one object of a choice from the others: the field that has one value in each. */
function nameOfOption(schema: JsonSchema, place: number): string {
  if (typeof schema.const === 'string') return schema.const;
  const fields = Object.entries(schema.properties ?? {});
  const fixed = fields.find(([, one]) => typeof one.const === 'string');
  if (fixed !== undefined) return String(fixed[1].const);
  const listed = fields.find(([, one]) => one.enum !== undefined);
  if (listed !== undefined) return (listed[1].enum ?? []).join(', ');
  const needed = schema.required ?? [];
  if (needed.length > 0) return needed.map(labelOf).join(', ');
  return typeof schema.type === 'string' ? schema.type : String(place + 1);
}

function choiceOf(options: readonly JsonSchema[]): FieldPlan {
  const isNull = (one: JsonSchema) => one.type === 'null';
  if (options.some(isNull)) {
    const rest = options.filter((one) => !isNull(one));
    if (rest.length === 0) return { kind: 'fixed', value: null };
    return { kind: 'or_none', plan: choiceOf(rest) };
  }
  const [only] = options;
  if (options.length === 1 && only !== undefined) return planOf(only);
  // Lists of words that were joined are one list of words.
  const words = options.map((one) =>
    typeof one.const === 'string'
      ? [one.const]
      : one.enum?.every((value) => typeof value === 'string')
        ? (one.enum as readonly string[])
        : null,
  );
  if (words.every((some) => some !== null)) return { kind: 'choice', values: [...new Set(words.flat())] };
  return {
    kind: 'one_of',
    options: options.map((one, place) => ({ name: nameOfOption(one, place), plan: planOf(one) })),
  };
}

/** What each row of a list is. Of a pair the contract says each place, and here all of them are of one kind. */
function itemOf({ items, prefixItems: places = [] }: JsonSchema): FieldPlan {
  if (typeof items === 'object') return planOf(items);
  const [first, ...others] = places.map(planOf);
  const isOne = others.every((one) => JSON.stringify(one) === JSON.stringify(first));
  return first !== undefined && isOne ? first : { kind: 'any' };
}

export function planOf(schema: JsonSchema): FieldPlan {
  if (schema.writeOnly === true) return { kind: 'secret' };
  const options = schema.anyOf ?? schema.oneOf;
  if (options !== undefined) return choiceOf(options);
  if (schema.const !== undefined) return { kind: 'fixed', value: schema.const };
  if (schema.enum !== undefined) return { kind: 'choice', values: schema.enum.map(String) };
  if (typeof schema.type === 'object')
    return choiceOf(schema.type.map((type) => ({ ...schema, type }) satisfies JsonSchema));
  switch (schema.type) {
    case 'string':
      if (schema.format === 'date') return { kind: 'date' };
      if (schema.format === 'date-time') return { kind: 'moment' };
      return {
        kind: 'text',
        format:
          schema.format === 'uuid'
            ? 'id'
            : schema.format === 'uri'
              ? 'url'
              : schema.format === 'email'
                ? 'email'
                : 'plain',
        long: (schema.maxLength ?? 0) > oneLine && schema.format === undefined,
      };
    case 'integer':
    case 'number':
      return { kind: 'number' };
    case 'boolean':
      return { kind: 'yes_no' };
    case 'array': {
      const tupleLength =
        (schema.items === undefined || schema.items === false) && (schema.prefixItems?.length ?? 0) > 0
          ? schema.prefixItems?.length
          : undefined;
      const minItems = schema.minItems ?? tupleLength;
      const maxItems = schema.maxItems ?? tupleLength;
      return {
        kind: 'list',
        item: itemOf(schema),
        ...(minItems === undefined ? {} : { minItems }),
        ...(maxItems === undefined ? {} : { maxItems }),
      };
    }
    case 'object': {
      const { properties, additionalProperties: more } = schema;
      if (properties === undefined || Object.keys(properties).length === 0) {
        if (typeof more !== 'object')
          return properties === undefined ? { kind: 'any' } : { kind: 'group', fields: [] };
        const { propertyNames } = schema as { readonly propertyNames?: JsonSchema };
        return {
          kind: 'pairs',
          names: (propertyNames?.enum as readonly string[]) ?? null,
          value: planOf(more),
        };
      }
      return {
        kind: 'group',
        fields: Object.entries(properties).map(([name, one]) => ({
          name,
          needed: schema.required?.includes(name) === true,
          plan: planOf(one),
        })),
      };
    }
    default:
      return { kind: 'any' };
  }
}

/** In the place of a value that is not written to its end. A contract that takes anything would take it too. */
export const unread = Symbol('not read yet');

export function hasUnread(value: unknown): boolean {
  if (value === unread) return true;
  if (Array.isArray(value)) return value.some(hasUnread);
  return isObject(value) && Object.values(value).some(hasUnread);
}

/** What a form begins with: nothing, and the values that can only be one. */
export function beginningOf(plan: FieldPlan): unknown {
  switch (plan.kind) {
    case 'fixed':
      return plan.value;
    case 'group':
      return Object.fromEntries(
        plan.fields.flatMap(({ name, needed, plan: of }) => {
          const value = needed ? beginningOf(of) : undefined;
          return value === undefined ? [] : [[name, value]];
        }),
      );
    default:
      return undefined;
  }
}

/** Which of the options a value is one of, by the values that can only be one. */
export function optionOf(plan: Extract<FieldPlan, { kind: 'one_of' }>, value: unknown): number | null {
  if (value === undefined) return null;
  const fits = ({ plan: one }: { readonly plan: FieldPlan }): boolean => {
    switch (one.kind) {
      case 'group':
        return (
          isObject(value) &&
          one.fields.every(({ name, plan: of }) => of.kind !== 'fixed' || value[name] === of.value) &&
          one.fields.every(
            ({ name, plan: of }) =>
              of.kind !== 'choice' || value[name] === undefined || of.values.includes(String(value[name])),
          ) &&
          Object.keys(value).every((name) => one.fields.some((field) => field.name === name))
        );
      case 'number':
        return typeof value === 'number';
      case 'yes_no':
        return typeof value === 'boolean';
      case 'list':
        return Array.isArray(value);
      case 'fixed':
        return value === one.value;
      case 'choice':
        return typeof value === 'string' && one.values.includes(value);
      default:
        return typeof value === 'string';
    }
  };
  // A word that the contract names goes before a text that may be anything: "none" beside the id of a record.
  const named = plan.options.findIndex(
    (one) => (one.plan.kind === 'fixed' || one.plan.kind === 'choice') && fits(one),
  );
  const found = named === -1 ? plan.options.findIndex(fits) : named;
  return found === -1 ? null : found;
}

/** The input with one field changed. A field without a value is not there. */
export function changed(value: unknown, name: string, next: unknown): Readonly<Record<string, unknown>> {
  const now = isObject(value) ? value : {};
  if (next !== undefined) return { ...now, [name]: next };
  const { [name]: _, ...rest } = now;
  return rest;
}

const isText = (plan: FieldPlan): boolean =>
  plan.kind === 'or_none' ? isText(plan.plan) : plan.kind === 'text';

/**
 * What a part of a form begins with on this page: also `product_id` and the record that is open, where it has a field
 * for them. Which of several shapes is meant the person says first, and the one they choose is then filled in.
 */
export function begunWith(plan: FieldPlan, known: Readonly<Record<string, string>>): unknown {
  const begun = beginningOf(plan);
  if (plan.kind !== 'group') return begun;
  const found = plan.fields.flatMap(({ name, plan: of }) => {
    const value = known[name];
    return value === undefined || !isText(of) ? [] : [[name, value] as const];
  });
  return { ...(isObject(begun) ? begun : {}), ...Object.fromEntries(found) };
}

/** The input that the form of an operation begins with. */
export function filledIn(
  schema: JsonSchema,
  known: Readonly<Record<string, string>>,
): Readonly<Record<string, unknown>> {
  const begun = begunWith(planOf(schema), known);
  return isObject(begun) ? begun : {};
}

/* A moment is written as a day and a time where the person is, and sent in UTC. */

function minutesAhead(at: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const there = Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'));
  return Math.round((there - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** `2027-01-14` and `09:30` in a time zone, as a moment. Undefined while either is missing. */
export function momentOf(day: string, time: string, zone: string): string | undefined {
  const asUtc = Date.parse(`${day}T${time}:00.000Z`);
  if (Number.isNaN(asUtc)) return undefined;
  // Twice, for a day on which the clock changes between the guess and the answer.
  const guess = asUtc - minutesAhead(new Date(asUtc), zone) * 60_000;
  return new Date(asUtc - minutesAhead(new Date(guess), zone) * 60_000).toISOString();
}

export function dayAndTimeOf(moment: string, zone: string): { readonly day: string; readonly time: string } {
  const at = Date.parse(moment);
  if (Number.isNaN(at)) return { day: '', time: '' };
  const there = new Date(at + minutesAhead(new Date(at), zone) * 60_000).toISOString();
  return { day: there.slice(0, 10), time: there.slice(11, 16) };
}
