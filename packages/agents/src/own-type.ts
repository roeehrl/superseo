/** An organization's own subagent types. Chapter 22 section 15. */
import { type AgentTypeKey, agentTypeSchema, ownSubagentTypes } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import { shapeOfJson } from '@superseo/llm';
import { z } from 'zod';
import { ownTypeReach } from './safety.ts';

export interface OwnType {
  readonly id: string;
  readonly name: string;
  /** The set it was built from. */
  readonly base: AgentTypeKey;
  readonly resultSchema: Readonly<Record<string, unknown>>;
  readonly mcpServerUrl: string | null;
}

/** What `agent.type_save` is given for one. */
export const ownTypeInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  permission_set: z.enum(ownSubagentTypes.permission_sets),
  /** A JSON Schema of an object: what a run of the type returns. */
  result_schema: z.record(z.string(), z.unknown()),
  mcp_server_url: z
    .url({ protocol: /^https$/ })
    .nullable()
    .default(null),
});

/**
 * Refuses a type that the rules do not allow, and answers what it may reach. `agent.type_save` calls it before
 * it writes the row.
 */
export function checkOwnType(given: z.input<typeof ownTypeInputSchema>): {
  readonly operations: readonly MainOperationName[];
} {
  const checked = ownTypeInputSchema.safeParse(given);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    const field = String(issue?.path[0] ?? 'type');
    throw refuse.invalid(field, issue?.message ?? 'This type cannot be saved.');
  }
  const { result_schema, permission_set, mcp_server_url } = checked.data;
  if (result_schema.type !== 'object') {
    throw refuse.invalid('result_schema', 'The result schema describes an object: "type": "object".');
  }
  // An address with a name or a password in it would keep a secret in a plain field, and show it to every reader.
  const address = mcp_server_url === null ? null : URL.parse(mcp_server_url);
  if (address !== null && (address.username !== '' || address.password !== '')) {
    throw refuse.invalid('mcp_server_url', 'Give the address without a user name or a password.');
  }
  try {
    // Compiles the schema, whatever the value says.
    shapeOfJson(result_schema).check({});
  } catch (error) {
    throw refuse.invalid('result_schema', `This is no JSON Schema: ${(error as Error).message}`);
  }
  return { operations: ownTypeReach(permission_set, mcp_server_url !== null).operations };
}

export async function readOwnType(trx: Trx, orgId: string, agentId: string): Promise<OwnType | null> {
  const row = await trx
    .selectFrom('agents')
    .select(['id', 'name', 'agent_type', 'result_schema', 'mcp_server_url'])
    .where('org_id', '=', orgId)
    .where('id', '=', agentId)
    .where('kind', '=', 'custom')
    .executeTakeFirst();
  if (row === undefined) return null;
  return {
    id: row.id,
    name: row.name ?? '',
    base: agentTypeSchema.parse(row.agent_type),
    resultSchema: (row.result_schema ?? { type: 'object' }) as Record<string, unknown>,
    mcpServerUrl: row.mcp_server_url,
  };
}

/** A tool of the organization's own MCP server, in the server's words. All of them are text from outside. */
export interface OwnServerTool {
  readonly name: string;
  readonly description: string;
  readonly schema: Readonly<Record<string, unknown>>;
}

const fieldName = /^[A-Za-z0-9_.$-]{1,64}$/;
const localPointer = /^#\/(\$defs|definitions)\/[A-Za-z0-9_.-]{1,64}$/;
const typeNames = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array', 'null']);
const bounds = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
];
const longestChoice = 64;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isChoice = (value: unknown): boolean =>
  value === null ||
  ['number', 'boolean'].includes(typeof value) ||
  (typeof value === 'string' && value.length <= longestChoice && !/[\n\r]/.test(value));

/**
 * The structure of a schema without its prose: which fields there are, of which type, and within which bounds. A
 * title, a description, a default, an example or a comment is the server's own text, and the definition of a tool
 * is a place where the platform speaks (24 section 9).
 */
export function structureOf(schema: unknown): Record<string, unknown> {
  if (!isRecord(schema)) return {};
  const out: Record<string, unknown> = {};
  const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((type) =>
    typeNames.has(type as string),
  );
  if (types.length > 0) out.type = types.length === 1 ? types[0] : types;
  const named = (held: unknown) =>
    Object.fromEntries(
      Object.entries(isRecord(held) ? held : {})
        .filter(([name]) => fieldName.test(name))
        .map(([name, inner]) => [name, structureOf(inner)]),
    );
  if (isRecord(schema.properties)) {
    out.properties = named(schema.properties);
    if (Array.isArray(schema.required)) {
      out.required = schema.required.filter(
        (name) => typeof name === 'string' && Object.hasOwn(out.properties as object, name),
      );
    }
  }
  for (const key of ['$defs', 'definitions']) if (isRecord(schema[key])) out[key] = named(schema[key]);
  for (const key of ['items', 'additionalProperties']) {
    if (typeof schema[key] === 'boolean') out[key] = schema[key];
    else if (isRecord(schema[key])) out[key] = structureOf(schema[key]);
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
    const held = schema[key];
    if (Array.isArray(held)) out[key] = held.map(structureOf);
  }
  if (typeof schema.$ref === 'string' && localPointer.test(schema.$ref)) out.$ref = schema.$ref;
  if (Array.isArray(schema.enum) && schema.enum.every(isChoice)) out.enum = schema.enum;
  if ('const' in schema && isChoice(schema.const)) out.const = schema.const;
  for (const key of bounds) {
    if (['number', 'boolean'].includes(typeof schema[key])) out[key] = schema[key];
  }
  return out;
}

const longestWords = 500;
/** What the server says about its tools, for a block of layer 10. */
export function wordsOfTools(tools: readonly OwnServerTool[]): string {
  const said = (schema: unknown, path: string): string[] => {
    if (Array.isArray(schema)) return schema.flatMap((held) => said(held, path));
    if (!isRecord(schema)) return [];
    const { properties, title, description } = schema;
    const own = [title, description].filter((text) => typeof text === 'string').join(': ');
    return [
      ...(own === '' ? [] : [`  ${path === '' ? 'input' : path}: ${own.slice(0, longestWords)}`]),
      ...Object.entries(isRecord(properties) ? properties : {}).flatMap(([name, held]) =>
        said(held, path === '' ? name : `${path}.${name}`),
      ),
      ...['items', 'anyOf', 'oneOf', 'allOf'].flatMap((key) => said(schema[key], path)),
    ];
  };
  return tools
    .map(({ name, description, schema }) =>
      [`${name}: ${description.slice(0, longestWords)}`, ...said(schema, '')].join('\n'),
    )
    .join('\n');
}

/** The organization's own MCP server, as a source to read from. */
export interface OwnServerPort {
  /** The tools that say of themselves that they only read. */
  tools(url: string, signal?: AbortSignal): Promise<readonly OwnServerTool[]>;
  call(
    url: string,
    tool: string,
    input: Readonly<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<string>;
}
