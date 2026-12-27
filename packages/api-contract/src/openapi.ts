/** The description of a server's operations in OpenAPI 3.1, made from the contracts. Chapter 26 section 4. */
import { z } from 'zod';
import { codingAgentRates } from './manifest/guardrails.ts';
import {
  callBodySchema,
  charactersHeader,
  isTextField,
  operationMethod,
  operationPath,
  partHeader,
} from './ops/address.ts';
import { adminContractLoaders } from './ops/admin/index.generated.ts';
import { type GroupContracts, isBuiltContract, type Server } from './ops/contract.ts';
import { mainContractLoaders } from './ops/main/index.generated.ts';
import { fieldTag } from './ops/tags.ts';
import { answerSchema } from './primitives/answer.ts';
import {
  adminGroups,
  adminOperations,
  mainGroups,
  mainOperations,
  type OperationEntry,
} from './registry/index.ts';

type Json = Record<string, unknown>;

export interface OpenApiPart {
  paths: Record<string, Json>;
}

const registries: Readonly<
  Record<Server, { groups: readonly { name: string }[]; operations: readonly OperationEntry[] }>
> = {
  main: { groups: mainGroups, operations: mainOperations },
  admin: { groups: adminGroups, operations: adminOperations },
};

const loaders: Readonly<
  Record<Server, Readonly<Record<string, () => Promise<{ default: GroupContracts }>>>>
> = {
  main: mainContractLoaders as unknown as Readonly<
    Record<string, () => Promise<{ default: GroupContracts }>>
  >,
  admin: adminContractLoaders as unknown as Readonly<
    Record<string, () => Promise<{ default: GroupContracts }>>
  >,
};

function schemaOf(schema: z.ZodType, io: 'input' | 'output'): Json {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, {
    io,
    unrepresentable: 'throw',
    reused: 'inline',
    // A format says it: the pattern behind it is long, and the same everywhere.
    override: ({ zodSchema, jsonSchema }) => {
      if (jsonSchema.format !== undefined) delete jsonSchema.pattern;
      if (fieldTag(zodSchema)?.kind === 'secret') jsonSchema.writeOnly = true;
    },
  });
  return rest;
}

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });
const title = (name: string): string =>
  name
    .split('_')
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join('');

/** The envelope with `data` left open, cut into the parts that every operation shares. */
function envelope() {
  const whole = schemaOf(answerSchema(z.unknown()), 'output');
  const components: Record<string, Json> = {};
  const alone: Json[] = [];
  const withData: Json[] = [];
  for (const branch of whole.oneOf as Json[]) {
    const properties = branch.properties as Record<string, Json>;
    const status = String(properties.status?.const);
    for (const [name, schema] of Object.entries(properties)) {
      if (name === 'status' || name === 'data' || schema.type === 'integer') continue;
      components[title(name)] = schema;
      properties[name] = ref(title(name));
    }
    if ('data' in properties) withData.push(branch);
    else {
      components[`Answer${title(status)}`] = branch;
      alone.push(ref(`Answer${title(status)}`));
    }
  }
  return { components, alone, withData };
}
const { components, alone, withData } = envelope();

/** What the answers of every operation share. */
export const openApiComponents: Readonly<Record<string, Json>> = components;

/** The answer of one operation, with its own data. Only a `person` line can answer `released`. */
function answerOf(output: z.ZodType, canBeReleased: boolean): Json {
  const data = schemaOf(output, 'output');
  const branches = withData.filter(
    (branch) => canBeReleased || !('released_under' in (branch.properties as Json)),
  );
  return {
    oneOf: [
      ...branches.map((branch) => ({ ...branch, properties: { ...(branch.properties as Json), data } })),
      ...alone,
    ],
  };
}

export const contractsOf = async (server: Server, group: string): Promise<GroupContracts> => {
  const load = loaders[server][group];
  if (load === undefined) throw new Error(`The ${server} registry has no group ${group}`);
  return (await load()).default;
};

/** The operations of one group that are built. */
export async function openApiPart(server: Server, group: string): Promise<OpenApiPart> {
  const { operations } = await contractsOf(server, group);
  const paths: Record<string, Json> = {};
  for (const entry of registries[server].operations) {
    const contract = entry.group === group ? operations[entry.name] : undefined;
    if (contract === undefined || !isBuiltContract(contract)) continue;
    const answer = {
      description: 'The envelope of every answer',
      content: {
        'application/json': {
          schema: answerOf(contract.output, entry.release === 'person' || entry.release === 'by_state'),
        },
      },
    };
    paths[operationPath(entry)] = {
      [operationMethod(entry.effect).toLowerCase()]: {
        operationId: entry.name,
        summary: entry.sentence,
        tags: [entry.group],
        'x-effect': entry.effect,
        'x-release': entry.release,
        'x-role': entry.role,
        'x-agents': entry.agents,
        ...(entry.effect === 'READ'
          ? { parameters: [...parametersOf(contract.input), ...sizeHeaders] }
          : {
              parameters: sizeHeaders,
              requestBody: {
                required: true,
                content: {
                  'application/json': {
                    schema: schemaOf(callBodySchema(contract.input, entry.effect), 'input'),
                  },
                },
              },
            }),
        responses: { default: answer },
      },
    };
  }
  return { paths };
}

/** How a script asks for a longer answer, or for the next part of one that was cut. */
const sizeHeaders: readonly Json[] = [
  {
    name: charactersHeader,
    in: 'header',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1000,
      maximum: codingAgentRates.answer_characters_most,
      default: codingAgentRates.answer_characters_default,
    },
  },
  { name: partHeader, in: 'header', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
];

function parametersOf(input: z.ZodObject): Json[] {
  const whole = schemaOf(input, 'input');
  const properties = (whole.properties ?? {}) as Record<string, Json>;
  const required = (whole.required ?? []) as string[];
  return Object.entries(properties).map(([name, schema]) => {
    const field = input.shape[name];
    const text = field !== undefined && isTextField(field);
    return {
      name,
      in: 'query',
      required: required.includes(name),
      ...(text ? { schema } : { content: { 'application/json': { schema } } }),
    };
  });
}

export async function openApiDocument(server: Server): Promise<Json> {
  const paths: Record<string, Json> = {};
  for (const { name } of registries[server].groups) {
    Object.assign(paths, (await openApiPart(server, name)).paths);
  }
  return {
    openapi: '3.1.0',
    info: { title: server === 'main' ? 'SuperSEO' : 'SuperSEO admin', version: '1' },
    paths,
    components: { schemas: components },
  };
}
