/** The registry of one server, as `mcp.operation_list` and `mcp.operation_get` answer it. Chapter 20. */
import {
  type AdminRole,
  adminRoleReaches,
  levelNeeded,
  loginLevel,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { contractsOf } from '@superseo/api-contract/openapi';
import {
  fieldTag,
  isBuiltContract,
  operationMethod,
  operationPath,
  refuse,
  type Server,
} from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import {
  type AdminLowestRole,
  adminGroups,
  adminOperations,
  callTool,
  canBeReleased,
  type Effect,
  type MainLowestRole,
  mainGroups,
  mainOperations,
  type OperationEntry,
  type OperationGroup,
  type Release,
} from '@superseo/api-contract/registry';
import { namedOperations, nearest, prefixes, toolsOf } from '@superseo/mcp';
import { z } from 'zod';
import { UnbuiltOperationError } from '../../pipeline/run.ts';

interface Roles {
  readonly main: MainLowestRole;
  readonly admin: AdminLowestRole;
}

const registries: {
  readonly [Of in Server]: {
    readonly operations: readonly OperationEntry<Roles[Of]>[];
    readonly groups: readonly OperationGroup[];
  };
} = {
  main: { operations: mainOperations, groups: mainGroups },
  admin: { operations: adminOperations, groups: adminGroups },
};

/**
 * What a list holds for a caller. A person sees every line, with the role that it needs (18b section 4.3). An
 * agent login sees what its level reaches, which is no `never` line, and an agent of the platform the
 * operations of its type.
 */
function isListed(entry: OperationEntry, server: Server, caller: ApiCaller): boolean {
  if (caller.kind === 'platform_agent') return caller.operations.has(entry.name);
  if (caller.kind !== 'person_agent') return true;
  const needed = levelNeeded(entry, server);
  return needed !== null && loginLevel(needed).rank <= loginLevel(caller.level).rank;
}

function isInRole(entry: OperationEntry, server: Server, caller: ApiCaller): boolean {
  if (caller.kind === 'platform_agent' || caller.kind === 'job') return true;
  if (entry.role === 'signed_in') return true;
  if (caller.role === null) return false;
  return server === 'main'
    ? mainRoleReaches(caller.role as MainRole, entry.role as MainRole)
    : adminRoleReaches(caller.role as AdminRole, entry.role as AdminRole);
}

/** Whether this caller may call the operation: by its role, and an agent by its level or its type too. */
export function mayCall(server: Server, caller: ApiCaller, name: string): boolean {
  const entry = (registries[server].operations as readonly OperationEntry[]).find(
    (line) => line.name === name,
  );
  return entry !== undefined && isListed(entry, server, caller) && isInRole(entry, server, caller);
}

function lineOf<Role extends string>(entry: OperationEntry<Role>, server: Server, caller: ApiCaller) {
  const line = entry as OperationEntry;
  return {
    name: entry.name,
    group: entry.group,
    sentence: entry.sentence,
    effect: entry.effect,
    release: entry.release,
    can_be_released: canBeReleased(line),
    agents: entry.agents,
    never: entry.agents === 'never' ? { reason: entry.never.reason, screen: entry.never.screen } : null,
    role: entry.role,
    in_role: isInRole(line, server, caller),
    level: levelNeeded(line, server),
    tool: entry.agents === 'never' ? null : callTool(line),
    screen: entry.screen,
  };
}

export interface RegistryFilter {
  readonly group?: string | undefined;
  readonly words?: string | undefined;
  readonly effect?: Effect | undefined;
  readonly release?: Release | undefined;
  readonly agents?: 'yes' | 'never' | undefined;
  readonly cursor?: string | undefined;
  readonly limit: number;
}

/** The cursor is the name of the last line that was shown. */
function placeAfter(cursor: string | undefined, operations: readonly OperationEntry[]): number {
  if (cursor === undefined) return 0;
  const name = Buffer.from(cursor, 'base64url').toString('utf8');
  const at = operations.findIndex((entry) => entry.name === name);
  if (at < 0) throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  return at + 1;
}

export function listOperations<Of extends Server>(server: Of, caller: ApiCaller, filter: RegistryFilter) {
  const { operations, groups } = registries[server];
  const { group, effect, release, agents, cursor, limit } = filter;
  if (group !== undefined && !groups.some(({ name }) => name === group)) {
    const near = nearest(
      group,
      groups.map(({ name }) => name),
    );
    throw refuse.invalid('group', `There is no group ${group}. The closest are ${near.join(', ')}.`);
  }
  const words = (filter.words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found = operations.filter((entry) => {
    const text = `${entry.name} ${entry.sentence} ${entry.screen}`.toLowerCase();
    return (
      isListed(entry as OperationEntry, server, caller) &&
      (group === undefined || entry.group === group) &&
      (effect === undefined || entry.effect === effect) &&
      (release === undefined || entry.release === release) &&
      (agents === undefined || entry.agents === agents) &&
      words.every((word) => text.includes(word))
    );
  });
  const after = placeAfter(cursor, operations as readonly OperationEntry[]);
  const rest = found.filter((entry) => operations.indexOf(entry) >= after);
  const shown = rest.slice(0, limit);
  const last = shown.at(-1);
  return {
    items: shown.map((entry) => lineOf(entry, server, caller)),
    next_cursor:
      rest.length > limit && last !== undefined ? Buffer.from(last.name).toString('base64url') : null,
    total: found.length,
    groups:
      cursor !== undefined
        ? []
        : groups
            .map(({ name, covers }) => ({
              name,
              covers,
              count: found.filter((entry) => entry.group === name).length,
            }))
            .filter(({ count }) => count > 0),
  };
}

/**
 * The tools that wrap a line, the closest first: the one that uses the fewest others beside it. A tool that changes
 * something is no way to read, and one that reads carries no change.
 */
function wrappersOf(entry: OperationEntry, server: Server): string[] {
  if (entry.agents === 'never') return [];
  return toolsOf[server]
    .flatMap((tool) => {
      const names = namedOperations(tool);
      return names?.includes(entry.name) && tool.effect === callTool(entry)
        ? [{ name: `${prefixes[server]}${tool.name}`, uses: names.length }]
        : [];
    })
    .sort((one, other) => one.uses - other.uses)
    .map(({ name }) => name);
}

/**
 * JSON Schema of an input, as the committed description of the API writes it. A secret is marked `writeOnly`: the
 * panel of 18b section 4.7 prints it as typed by the person, and never its value.
 */
function schemaOf(input: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(input, {
    io: 'input',
    unrepresentable: 'throw',
    reused: 'inline',
    // A format says it: the pattern behind it is long, and the same everywhere.
    override: ({ zodSchema, jsonSchema }) => {
      if (jsonSchema.format !== undefined) delete jsonSchema.pattern;
      if (fieldTag(zodSchema)?.kind === 'secret') jsonSchema.writeOnly = true;
    },
  });
  return schema;
}

/**
 * One line with what it takes to call it. A line above the caller's level or role is answered too, because it
 * says what is missing. An agent of the platform finds only the operations of its type.
 */
export async function operationOf<Of extends Server>(server: Of, caller: ApiCaller, name: string) {
  const known = registries[server].operations.filter(
    (entry) => caller.kind !== 'platform_agent' || caller.operations.has(entry.name),
  );
  const entry = known.find((line) => line.name === name);
  if (entry === undefined) {
    const near = nearest(
      name,
      known.map((line) => line.name),
    );
    throw refuse.invalid(
      'name',
      `There is no operation ${name}. The closest are ${near.join(', ')}. mcp.operation_list finds others.`,
    );
  }
  const contract = (await contractsOf(server, entry.group)).operations[name];
  // Nobody may call it yet, and a made-up schema would say otherwise. A released server has none of these.
  if (contract === undefined || !isBuiltContract(contract)) throw new UnbuiltOperationError(name);
  return {
    ...lineOf(entry, server, caller),
    method: operationMethod(entry.effect),
    path: operationPath(entry),
    workflow_tools: wrappersOf(entry as OperationEntry, server),
    input_schema: schemaOf(contract.input),
  };
}
