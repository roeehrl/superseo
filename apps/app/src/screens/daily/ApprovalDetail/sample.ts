/**
 * Records of a test by their contract. `sample('approval.get', { ... })` has every field of the answer: what the
 * test says of it, and otherwise the emptiest value that the contract takes. So a test names only what it is about.
 */
import { mainContractLoaders } from '@superseo/api-contract/ops/main';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { DataOf } from '@superseo/screens/define';
import { fixedId } from '@superseo/screens/testing';
import { z } from 'zod';

const at = '2027-01-12T09:00:00.000Z';

const texts: Readonly<Record<string, string>> = {
  uuid: fixedId('sample', 'empty'),
  datetime: at,
  date: '2027-01-12',
  time: '09:00',
  url: 'https://example.com/',
  email: 'someone@example.com',
};

/** The emptiest value of a schema: null, nothing in a list, the first of a closed list, and the least number. */
function emptiest(schema: z.core.$ZodType): unknown {
  if (schema instanceof z.ZodNullable) return null;
  if (schema instanceof z.ZodOptional) return undefined;
  if (schema instanceof z.ZodDefault) return schema.def.defaultValue;
  if (schema instanceof z.ZodPipe) return emptiest(schema.def.in);
  if (schema instanceof z.ZodLazy) return emptiest(schema.def.getter());
  if (schema instanceof z.ZodUnion) {
    const [first] = schema.def.options;
    return first === undefined ? null : emptiest(first);
  }
  if (schema instanceof z.ZodArray) return schema.safeParse([]).success ? [] : [emptiest(schema.element)];
  if (schema instanceof z.ZodRecord) return {};
  if (schema instanceof z.ZodObject)
    return Object.fromEntries(
      Object.entries(schema.shape as Record<string, z.core.$ZodType>).map(([key, field]) => [
        key,
        emptiest(field),
      ]),
    );
  if (schema instanceof z.ZodEnum) return schema.options[0];
  if (schema instanceof z.ZodLiteral) return [...schema.values][0];
  if (schema instanceof z.ZodBoolean) return false;
  if (schema instanceof z.ZodNumber) return [0, 1].find((one) => schema.safeParse(one).success) ?? 0;
  if (schema instanceof z.ZodStringFormat) return texts[schema.format ?? ''] ?? 'none';
  return schema instanceof z.ZodString ? 'none' : null;
}

/** Every field of a record inside an answer, named by a schema of a contract. */
export function record<Schema extends z.ZodType>(
  schema: Schema,
  change: Partial<z.output<Schema>>,
): z.output<Schema> {
  return { ...(emptiest(schema) as object), ...(change as object) } as z.output<Schema>;
}

const groups = await Promise.all(Object.values(mainContractLoaders).map((load) => load()));
const contracts = Object.assign({}, ...groups.map((group) => group.default.operations)) as Readonly<
  Record<string, { output: z.ZodType }>
>;

export function sample<const Name extends MainOperationName>(
  operation: Name,
  change: Partial<DataOf<'main', Name>>,
): DataOf<'main', Name> {
  const contract = contracts[operation];
  if (contract === undefined) throw new Error(`There is no contract of ${operation}`);
  return record(contract.output, change as object) as DataOf<'main', Name>;
}
