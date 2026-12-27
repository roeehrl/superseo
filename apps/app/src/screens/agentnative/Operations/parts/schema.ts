/** The input of a line in words, and an example of it. Both are read from its schema and never written by hand. */
import type { Formatter, Translator } from '@superseo/i18n';
import type { JsonSchema } from '@superseo/screens/call';

const some = '…';
const typesOf = ({ type }: JsonSchema): readonly string[] =>
  type === undefined ? [] : typeof type === 'string' ? [type] : type;

const choicesOf = (schema: JsonSchema): readonly JsonSchema[] => [
  ...(schema.anyOf ?? []),
  ...(schema.oneOf ?? []),
];

export function typeInWords(schema: JsonSchema, t: Translator): string {
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum !== undefined) return schema.enum.map(String).join(' | ');
  const choices = choicesOf(schema);
  if (choices.length > 0)
    return [...new Set(choices.map((one) => typeInWords(one, t)))].reduce((first, second) =>
      t('operations.type.or', { first, second }),
    );
  if (typeof schema.items === 'object')
    return t('operations.type.list', { of: typeInWords(schema.items, t) });
  const [type] = typesOf(schema);
  if (type === undefined) return t('operations.type.any');
  if (type === 'object') return t('operations.type.object');
  return schema.format ?? type;
}

/** The bounds, and what the contract says of the field. */
export function aboutInWords(schema: JsonSchema, t: Translator, format: Formatter): string {
  if (schema.writeOnly === true) return t('operations.one.secret');
  const { minimum: least, maximum: most, maxLength } = schema;
  const low = least === undefined ? null : format.number(least);
  const high = most === undefined || most >= Number.MAX_SAFE_INTEGER ? null : format.number(most);
  const bounds =
    maxLength !== undefined
      ? t('operations.limits.long', { high: format.number(maxLength) })
      : low !== null && high !== null
        ? t('operations.limits.between', { low, high })
        : low !== null
          ? t('operations.limits.least', { low })
          : high !== null
            ? t('operations.limits.most', { high })
            : null;
  return [schema.description, bounds].filter((one) => typeof one === 'string').join(' ');
}

export interface InputField {
  readonly name: string;
  readonly schema: JsonSchema;
  readonly isNeeded: boolean;
}

export const fieldsOf = (schema: JsonSchema): readonly InputField[] =>
  Object.entries(schema.properties ?? {}).map(([name, one]) => ({
    name,
    schema: one,
    isNeeded: schema.required?.includes(name) === true,
  }));

/** As many fields as tell what a line is about, where its schema asks for none by itself. */
const someFields = 5;

/**
 * The least that the schema takes: its required fields, with a value of the right kind in each. `needsSome`: where
 * none is required, the first ones of the contract, which are what the line is about.
 */
export function exampleOf(schema: JsonSchema, needsSome = false): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum !== undefined) return schema.enum[0];
  const [first] = choicesOf(schema);
  if (first !== undefined) return exampleOf(first);
  switch (typesOf(schema)[0]) {
    case 'object':
      return Object.fromEntries(
        fieldsShown(schema, needsSome).map(({ name, schema: one }) => [name, exampleOf(one)]),
      );
    case 'array':
      return typeof schema.items === 'object' ? [exampleOf(schema.items)] : [];
    case 'number':
    case 'integer':
      return schema.minimum !== undefined && schema.minimum > 0 ? schema.minimum : 1;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return some;
  }
}

function fieldsShown(schema: JsonSchema, needsSome: boolean): readonly InputField[] {
  const fields = fieldsOf(schema);
  const needed = fields.filter(({ isNeeded }) => isNeeded);
  return needed.length > 0 || !needsSome ? needed : fields.slice(0, someFields);
}
