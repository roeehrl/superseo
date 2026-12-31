/**
 * Full-parity Companion tools for in-app chats: lets the Companion discover and invoke every operation
 * in the main registry that the thread owner's role reaches, and inspect or guide the user's open tab.
 *
 * All platform boundaries still hold identically to MCP:
 * - `agents === 'never'` lines are refused by the pipeline with the screen where a person acts.
 * - `role` and `level` are resolved from the thread owner's current membership (read-only viewers get read tools only).
 * - `DANGER` lines with `release === 'confirm'` return `needs_confirm` unless `confirm: true` is passed after the user agrees.
 * - Outward `person` / `by_state` lines go through the release desk (`pending_approval` or `released` under standing approval).
 */
import { type LoginLevel, type MainRole, mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { isBuiltContract, refuse, screenOf, screenPath, unlistedScreens } from '@superseo/api-contract/ops';
import type { PersonAgentCaller } from '@superseo/api-contract/ports';
import type { Answer } from '@superseo/api-contract/primitives';
import { isMainOperation, mainOperations, type OperationEntry } from '@superseo/api-contract/registry';
import { mainScreenManifest } from '@superseo/api-contract/screens';
import { shapeOf, type ToolDefinition } from '@superseo/llm';
import { z } from 'zod';
import type { Working } from './conversation.ts';
import type { EngineDeps, ToolOutcome } from './session.ts';
import { renderAnswer } from './tools.ts';

export const companionToolNames = [
  'companion__operations',
  'companion__read',
  'companion__write',
  'companion__act',
  'companion__gui',
] as const;
export type CompanionToolName = (typeof companionToolNames)[number];

const companionReadOnlyTools: ReadonlySet<string> = new Set([
  'companion__operations',
  'companion__read',
  'companion__gui',
]);

const roleToLevel = (role: MainRole | null): LoginLevel => {
  if (role === 'owner' || role === 'admin') return 'administer';
  if (role === 'member') return 'operate';
  return 'read_only';
};

const levelReaches = (have: LoginLevel, need: LoginLevel): boolean => {
  const rank: Readonly<Record<LoginLevel, number>> = { read_only: 0, operate: 1, administer: 2 };
  return rank[have] >= rank[need];
};

const entryLevel = (entry: OperationEntry): LoginLevel => {
  if (entry.effect === 'READ') return 'read_only';
  return entry.role === 'owner' || entry.role === 'admin' ? 'administer' : 'operate';
};

const companionPrefix = 'companion__';

/** Checks Companion tool definitions against `mainOperations` and `mainScreenManifest`. */
export function problemsOfCompanion(operations: readonly OperationEntry[] = mainOperations): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const name of companionToolNames) {
    if (seen.has(name)) problems.push(`${name} is defined twice`);
    seen.add(name);
  }
  for (const entry of operations) {
    const asDirect = entry.name.replace('.', '__');
    if (asDirect.startsWith(companionPrefix)) {
      problems.push(`operation ${entry.name} collides with Companion tool namespace`);
    }
    if (entry.agents === 'never') {
      const screen = entry.never.screen;
      const exists = screenOf('main', screen) !== undefined || screen in unlistedScreens.main;
      if (!exists) problems.push(`${entry.name} names unknown screen ${screen}`);
      continue;
    }
    if (entry.effect !== 'READ' && entry.effect !== 'WRITE' && entry.effect !== 'DANGER') {
      problems.push(`${entry.name} has unmapped effect ${String(entry.effect)}`);
    }
  }
  return problems;
}

/** Summary of parity coverage between `mainOperations` and the Companion tool layer. */
export function companionCatalogSummary() {
  const read = mainOperations.filter((entry) => entry.agents !== 'never' && entry.effect === 'READ').length;
  const write = mainOperations.filter((entry) => entry.agents !== 'never' && entry.effect === 'WRITE').length;
  const act = mainOperations.filter((entry) => entry.agents !== 'never' && entry.effect === 'DANGER').length;
  const humanOnly = mainOperations.filter((entry) => entry.agents === 'never').length;
  return {
    total: mainOperations.length,
    agentCallable: read + write + act,
    read,
    write,
    act,
    humanOnly,
    screens: mainScreenManifest.screens.length,
  };
}

function assertCompanionParity(): void {
  const problems = problemsOfCompanion();
  if (problems.length > 0) {
    throw new Error(`Companion parity check failed:\n${problems.join('\n')}`);
  }
}
assertCompanionParity();

/** Resolves the thread owner's current identity and role in this organization into a Companion `PersonAgentCaller`. */
export async function resolveCompanionCaller(
  deps: EngineDeps,
  about: { readonly orgId: string; readonly runId: string; readonly ownerIdentityId: string },
): Promise<PersonAgentCaller | null> {
  const row = await deps.database.transaction(
    { kind: 'job', app: 'app', orgId: about.orgId, identityId: about.ownerIdentityId },
    async (trx) => {
      const member = await trx
        .selectFrom('memberships as m')
        .innerJoin('identities as i', 'i.id', 'm.identity_id')
        .select(['m.id as membership_id', 'm.role', 'i.name', 'i.email'])
        .where('m.org_id', '=', about.orgId)
        .where('m.identity_id', '=', about.ownerIdentityId)
        .where('m.removed_at', 'is', null)
        .executeTakeFirst();
      return member ?? null;
    },
    { readOnly: true },
  );
  if (row === null) return null;
  const role = row.role as MainRole;
  return {
    kind: 'person_agent',
    server: 'main',
    channel: 'connector',
    identityId: about.ownerIdentityId,
    name: row.name === '' ? row.email : row.name,
    orgId: about.orgId,
    membershipId: row.membership_id,
    role,
    scopeOrgIds: null,
    level: roleToLevel(role),
    loginId: null,
    tokenId: null,
    clientId: null,
    clientName: 'Companion',
    runId: about.runId,
  };
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0] ?? 0;
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const up = prev[j] ?? 0;
      const left = prev[j - 1] ?? 0;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(up + 1, left + 1, diag + cost);
      diag = up;
    }
  }
  return prev[b.length] ?? 0;
}

function nearestOperations(asked: string, count = 5): string[] {
  const lower = asked.toLowerCase();
  return [...mainOperations]
    .map((entry) => ({ name: entry.name, dist: editDistance(lower, entry.name.toLowerCase()) }))
    .sort((a, b) => a.dist - b.dist || a.name.localeCompare(b.name))
    .slice(0, count)
    .map(({ name }) => name);
}

const okJson = (data: unknown): ToolOutcome => ({
  answer: { status: 'ok', data },
  text: renderAnswer({ status: 'ok', data }).text,
  outside: false,
  isError: false,
  childRunId: null,
  stepSeq: 0,
});

const refusedOutcome = (refusal: Extract<Answer<unknown>, { status: 'refused' }>['refusal']): ToolOutcome => {
  const answer: Answer<unknown> = { status: 'refused', refusal };
  return {
    answer,
    text: renderAnswer(answer).text,
    outside: false,
    isError: true,
    childRunId: null,
    stepSeq: 0,
  };
};

const guiFraction = { type: 'number', minimum: 0, maximum: 1 } as const;
const guiAnchorSchema = {
  oneOf: [
    { type: 'object', properties: { testid: { type: 'string' } }, required: ['testid'] },
    {
      type: 'object',
      properties: { text: { type: 'string' }, kind: { type: 'string' }, nth: { type: 'integer' } },
      required: ['text'],
    },
    {
      type: 'object',
      properties: { x: guiFraction, y: guiFraction, width: guiFraction, height: guiFraction },
      required: ['x', 'y'],
    },
  ],
} as const;

export function buildCompanionTools(caller: PersonAgentCaller): ToolDefinition[] {
  const canWrite = caller.level !== 'read_only';
  const defs: ToolDefinition[] = [
    {
      name: 'companion__operations',
      description:
        'Discover any operation in SuperSEO (full GUI and MCP parity). Pass "operation" for its exact input schema and release rule, or "group"/"words" to search operations reachable by the user.',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          operation: {
            type: 'string',
            description: 'Exact operation name such as "plan.item_revise" or "settings.update".',
          },
          group: {
            type: 'string',
            description: 'Group name such as "plan", "product", "draft", "settings".',
          },
          words: { type: 'string', description: 'Keywords to match in operation names or descriptions.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Max rows (default 40).' },
        },
      },
    },
    {
      name: 'companion__read',
      description:
        'Run any READ operation in SuperSEO as the user (changes nothing). Use companion__operations to find exact names and input schemas.',
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['operation'],
        properties: {
          operation: { type: 'string', description: 'Exact READ operation name.' },
          input: { type: 'object', description: 'Input object matching the operation schema.' },
        },
      },
    },
    {
      name: 'companion__write',
      description:
        "Run any WRITE operation in SuperSEO as the user (changes records or starts work; nothing leaves in anyone's name). Use companion__operations first when unsure of the input schema.",
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['operation'],
        properties: {
          operation: { type: 'string', description: 'Exact WRITE operation name.' },
          input: { type: 'object', description: 'Input object matching the operation schema.' },
        },
      },
    },
    {
      name: 'companion__act',
      description:
        'Run any DANGER operation in SuperSEO as the user. Operations with release "confirm" return a preview when confirm is false/omitted — tell the user what would happen and what it costs, and pass confirm: true only after they agree. Operations with release "person" go through the release desk.',
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['operation'],
        properties: {
          operation: { type: 'string', description: 'Exact DANGER operation name.' },
          input: { type: 'object', description: 'Input object matching the operation schema.' },
          confirm: {
            type: 'boolean',
            description: 'Set true only after the user explicitly confirmed the preview in chat.',
          },
        },
      },
    },
    {
      name: 'companion__gui',
      description: canWrite
        ? 'Inspect or guide the user\'s open SuperSEO browser tab: "look" reads what is on screen, "show" navigates the tab to a screen, "mark" highlights/circles controls or rows (e.g. testid "plan-item-<id>"), "clear" removes marks, and "open_link" builds an exact app link.'
        : 'Inspect the user\'s open SuperSEO browser tab ("look") or build an exact app link ("open_link").',
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: {
            type: 'string',
            enum: canWrite ? ['look', 'show', 'mark', 'clear', 'open_link'] : ['look', 'open_link'],
          },
          screen: { type: 'string', description: 'Screen name for "show" or "open_link".' },
          params: { type: 'object', description: 'String params map for the screen address.' },
          view_id: { type: 'string', description: 'Optional tab view_id; defaults to the current tab.' },
          marks: {
            type: 'array',
            maxItems: 12,
            items: {
              type: 'object',
              required: ['shape'],
              properties: {
                shape: {
                  type: 'string',
                  enum: ['pointer', 'outline', 'circle', 'highlight', 'underline', 'note', 'step'],
                },
                anchor: guiAnchorSchema,
                text: { type: 'string' },
                colour: { type: 'string', enum: ['agent', 'blue', 'green', 'purple', 'grey'] },
                number: { type: 'integer' },
                seconds: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  ];
  return canWrite ? defs : defs.filter((def) => companionReadOnlyTools.has(def.name));
}

const opByName = new Map<string, OperationEntry>(mainOperations.map((entry) => [entry.name, entry]));

const opsInputSchema = z.object({
  operation: z.string().max(100).optional(),
  group: z.string().max(60).optional(),
  words: z.string().max(200).optional(),
  limit: z.int().min(1).max(200).optional(),
});

const callInputSchema = z.object({
  operation: z.string().min(1).max(100),
  input: z.record(z.string(), z.unknown()).default({}),
  confirm: z.boolean().optional(),
});

const guiInputSchema = z.object({
  action: z.enum(['look', 'show', 'mark', 'clear', 'open_link']),
  screen: z.string().max(100).optional(),
  params: z.record(z.string(), z.string()).default({}),
  view_id: z.uuid().optional(),
  marks: z.array(z.record(z.string(), z.unknown())).max(12).optional(),
});

function formatEntry(entry: OperationEntry) {
  return {
    name: entry.name,
    group: entry.group,
    effect: entry.effect,
    release: entry.release,
    role: entry.role,
    screen: entry.screen,
    sentence: entry.sentence,
    agents: entry.agents,
    ...(entry.agents === 'never' ? { never: entry.never } : {}),
  };
}

export async function runCompanionTool(
  working: Working,
  caller: PersonAgentCaller,
  defaultViewId: string | undefined,
  key: string,
  name: string,
  rawGiven: unknown,
): Promise<ToolOutcome | null> {
  if (!name.startsWith(companionPrefix)) return null;
  const { deps, session } = working;

  if (name === 'companion__operations') {
    const parsed = opsInputSchema.safeParse(rawGiven ?? {});
    if (!parsed.success)
      return refusedOutcome(refuse.invalid('input', z.prettifyError(parsed.error)).refusal);
    const { operation, group, words, limit = 40 } = parsed.data;
    if (operation !== undefined) {
      const entry = opByName.get(operation);
      if (entry === undefined) {
        return okJson({
          found: false,
          operation,
          closest: nearestOperations(operation),
        });
      }
      const contract = isMainOperation(operation) ? deps.contracts(operation) : undefined;
      const schema =
        contract !== undefined && isBuiltContract(contract) ? shapeOf(contract.input).schema : null;
      return okJson({ found: true, ...formatEntry(entry), schema });
    }
    const queryWords = (words ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w !== '');
    const items = mainOperations
      .filter((entry) => {
        if (
          caller.role !== null &&
          entry.role !== 'signed_in' &&
          !mainRoleReaches(caller.role as MainRole, entry.role)
        ) {
          return false;
        }
        if (group !== undefined && entry.group !== group) return false;
        if (queryWords.length === 0) return true;
        const text = `${entry.name} ${entry.group} ${entry.screen} ${entry.sentence}`.toLowerCase();
        return queryWords.every((word) => text.includes(word));
      })
      .slice(0, limit)
      .map(formatEntry);
    return okJson({
      count: items.length,
      items,
      ...(items.length === 0 && words !== undefined ? { closest: nearestOperations(words) } : {}),
    });
  }

  if (name === 'companion__read' || name === 'companion__write' || name === 'companion__act') {
    const expectedEffect =
      name === 'companion__read' ? 'READ' : name === 'companion__write' ? 'WRITE' : 'DANGER';
    const parsed = callInputSchema.safeParse(rawGiven ?? {});
    if (!parsed.success)
      return refusedOutcome(refuse.invalid('input', z.prettifyError(parsed.error)).refusal);
    const { operation, input, confirm } = parsed.data;
    const entry = opByName.get(operation);
    if (entry === undefined) {
      return refusedOutcome(
        refuse.invalid(
          'operation',
          `Unknown operation "${operation}". Closest: ${nearestOperations(operation).join(', ')}.`,
        ).refusal,
      );
    }
    if (entry.agents !== 'never' && entry.effect !== expectedEffect) {
      const rightTool =
        entry.effect === 'READ'
          ? 'companion__read'
          : entry.effect === 'WRITE'
            ? 'companion__write'
            : 'companion__act';
      return refusedOutcome(
        refuse.invalid('operation', `${operation} is a ${entry.effect} operation. Call ${rightTool} instead.`)
          .refusal,
      );
    }
    if (entry.agents !== 'never' && !levelReaches(caller.level, entryLevel(entry))) {
      return refusedOutcome(refuse.level(entryLevel(entry)).refusal);
    }
    return session.callAsPersonAgent(key, {
      tool: name,
      operation,
      input,
      confirm: name === 'companion__act' && confirm === true,
      caller,
    });
  }

  if (name === 'companion__gui') {
    const parsed = guiInputSchema.safeParse(rawGiven ?? {});
    if (!parsed.success)
      return refusedOutcome(refuse.invalid('input', z.prettifyError(parsed.error)).refusal);
    const { action, screen, params, marks } = parsed.data;
    const viewId = parsed.data.view_id ?? defaultViewId;
    if (caller.level === 'read_only' && action !== 'look' && action !== 'open_link') {
      return refusedOutcome(refuse.level('operate').refusal);
    }
    if (action === 'open_link') {
      if (screen === undefined) {
        return refusedOutcome(refuse.invalid('screen', 'Name the screen for open_link.').refusal);
      }
      const entry = screenOf('main', screen);
      if (entry === undefined) {
        return refusedOutcome(refuse.notFound(`screen ${screen}`).refusal);
      }
      const path = screenPath('main', screen, params);
      if (path === undefined) {
        return refusedOutcome(
          refuse.invalid('params', `Missing or invalid parameters for ${screen}.`).refusal,
        );
      }
      return okJson({ screen, params, path, sentence: entry.sentence });
    }
    if (action === 'look') {
      return session.callAsPersonAgent(key, {
        tool: name,
        operation: 'gui.view_state_get',
        input: viewId === undefined ? {} : { view_id: viewId },
        confirm: false,
        caller,
      });
    }
    const linked = await session.callAsPersonAgent(`${key}:link`, {
      tool: name,
      operation: 'gui.link_set',
      input: viewId === undefined ? {} : { view_id: viewId },
      confirm: false,
      caller,
    });
    if (linked.isError) return linked;
    if (action === 'clear') {
      return session.callAsPersonAgent(`${key}:clear`, {
        tool: name,
        operation: 'gui.intent_send',
        input: { kind: 'clear', ...(viewId === undefined ? {} : { view_id: viewId }) },
        confirm: false,
        caller,
      });
    }
    if (action === 'mark') {
      if (marks === undefined || marks.length === 0) {
        return refusedOutcome(refuse.invalid('marks', 'Provide at least one mark.').refusal);
      }
      return session.callAsPersonAgent(`${key}:mark`, {
        tool: name,
        operation: 'gui.intent_send',
        input: { kind: 'mark', marks, ...(viewId === undefined ? {} : { view_id: viewId }) },
        confirm: false,
        caller,
      });
    }
    if (screen === undefined) {
      return refusedOutcome(refuse.invalid('screen', 'Name the screen to show.').refusal);
    }
    const shown = await session.callAsPersonAgent(`${key}:show`, {
      tool: name,
      operation: 'gui.intent_send',
      input: { kind: 'show', screen, params, ...(viewId === undefined ? {} : { view_id: viewId }) },
      confirm: false,
      caller,
    });
    if (shown.isError || marks === undefined || marks.length === 0) return shown;
    return session.callAsPersonAgent(`${key}:mark`, {
      tool: name,
      operation: 'gui.intent_send',
      input: { kind: 'mark', marks, ...(viewId === undefined ? {} : { view_id: viewId }) },
      confirm: false,
      caller,
    });
  }

  return refusedOutcome(refuse.invalid('tool', `Unknown Companion tool ${name}`).refusal);
}
