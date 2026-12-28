/** Agent types with what each may call. Chapter 22 sections 1.1 and 15. */
import { offeredOperations, ownTypeReach, reachOf } from '@superseo/agents';
import {
  type AgentTypeKey,
  agentType,
  agentTypeKeys,
  ownSubagentTypes,
  type SafetyProfile,
} from '@superseo/api-contract/manifest/agents';
import type { heldOperationSchema, shownAgentTypeSchema } from '@superseo/api-contract/ops/main/agent';
import { type MainOperationName, mainOperation } from '@superseo/api-contract/registry';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

type Shown = z.infer<typeof shownAgentTypeSchema>;
type Held = z.infer<typeof heldOperationSchema>;

/** The types that exist only as runs, in the order of the design. */
export const subagentTypeKeys: readonly AgentTypeKey[] = agentTypeKeys.filter(
  (key) => agentType(key).level === 'subagent',
);

export const heldOperations = (names: readonly MainOperationName[]): Held[] =>
  names.map((name) => {
    const { effect, release, sentence } = mainOperation(name);
    return { name, effect, release, sentence };
  });

const flagsOf = ({ outside_text, private_data, outward_reach, kept_to_two_by }: SafetyProfile) => ({
  outside_text,
  private_data,
  outward_reach,
  kept_to_two_by,
});

const budgetOf = (key: AgentTypeKey): Shown['budget'] => {
  const { budget_micros, max_steps, deadline_seconds, unit } = agentType(key).budget;
  return { budget_micros, max_steps, deadline_seconds, unit };
};

export interface RunsOfType {
  readonly open_runs: number;
  readonly last_run_at: string | null;
}

/** How each type is used: by its key, and an own type by its id. */
export async function readUse(ctx: ReadContext): Promise<(keyOrId: string) => RunsOfType> {
  const inScope: RawBuilder<unknown> =
    ctx.productId === null ? sql`true` : sql`product_id = ${ctx.productId}`;
  const { rows } = await sql<{ used: string; open: string; last: Date }>`
    select case agent_type when 'custom' then agent_id::text else agent_type end as used,
      count(*) filter (where finished_at is null) as open, max(created_at) as last
    from runs where org_id = ${ctx.orgId} and ${inScope} group by 1`.execute(ctx.trx);
  return (keyOrId) => {
    const row = rows.find(({ used }) => used === keyOrId);
    return { open_runs: Number(row?.open ?? 0), last_run_at: row?.last.toISOString() ?? null };
  };
}

export function describePlatformType(key: AgentTypeKey, use: RunsOfType): Shown {
  const { name, purpose, modes, safety } = agentType(key);
  const shownModes = modes.map((mode) => ({
    key: mode.key,
    when: mode.when,
    operations: offeredOperations(mode.safety, mode.operations),
    safety: flagsOf(mode.safety),
  }));
  const all = new Set(
    shownModes.length > 0
      ? shownModes.flatMap(({ operations }) => operations)
      : offeredOperations(safety, reachOf(key, null).operations),
  );
  return {
    id: null,
    type: key,
    name,
    is_own: false,
    purpose,
    permission_set: null,
    modes: shownModes.map((mode) => ({ ...mode, operations: heldOperations(mode.operations) })),
    operations: heldOperations([...all]),
    safety: flagsOf(safety),
    budget: budgetOf(key),
    own: null,
    ...use,
  };
}

interface OwnRow {
  readonly id: string;
  readonly agent_type: AgentTypeKey;
  readonly name: string;
  readonly result_schema: Record<string, unknown> | null;
  readonly mcp_server_url: string | null;
  readonly paused: boolean;
  readonly removed_at: Date | null;
  readonly created_by: string | null;
  readonly created_via_login_id: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly items: { readonly id: string; readonly text: string }[] | null;
  readonly version: number | null;
  readonly drafts:
    | { readonly version_id: string; readonly version: number; readonly items: RuleRow[] }[]
    | null;
}
type RuleRow = { readonly id: string; readonly text: string };

/** The saved rules that no run uses yet: the newest draft that was written after the version in force. */
export const openDraftOf = <Version extends { readonly version: number; readonly state: string }>(
  versions: readonly Version[],
  currentVersion: number,
): Version | null =>
  versions
    .filter(({ state, version }) => state === 'draft' && version > currentVersion)
    .sort((one, other) => other.version - one.version)[0] ?? null;

const ruleOf = ({ id, text }: RuleRow): RuleRow => ({ id, text });

/** The organization's own types: those in use, or the one that `agentId` names, also after it was removed. */
export async function describeOwnTypes(ctx: ReadContext, agentId?: string): Promise<Shown[]> {
  const { rows } = await sql<OwnRow>`
    select a.id, a.agent_type, a.name, a.result_schema, a.mcp_server_url, a.paused, a.removed_at, a.created_by,
      a.created_via_login_id, a.created_at, greatest(a.updated_at, v.updated_at) as updated_at, v.items, v.version, (
        select jsonb_agg(jsonb_build_object('version_id', d.id, 'version', d.version, 'items', d.items)
          order by d.version desc)
        from instruction_versions d where d.org_id = a.org_id and d.instruction_id = i.id and d.state = 'draft'
          and d.version > coalesce(v.version, 0)) as drafts
    from agents a
    left join instructions i on i.org_id = a.org_id and i.agent_id = a.id and i.layer = 'role'
      and i.product_id is null and i.campaign_id is null
    left join instruction_versions v on v.org_id = a.org_id and v.id = i.current_version_id
    where a.org_id = ${ctx.orgId} and a.kind = 'custom'
      and ${agentId === undefined ? sql`a.removed_at is null` : sql`a.id = ${agentId}`}
    order by lower(a.name), a.id`.execute(ctx.trx);
  if (rows.length === 0) return [];
  const use = await readUse(ctx);
  const maker = (row: OwnRow) => ({ by: row.created_by, via: row.created_via_login_id });
  const named = await actorsOf(ctx, rows.map(maker));
  return rows.map((row): Shown => {
    const [draft] = row.drafts ?? [];
    const { profile, operations } = ownTypeReach(row.agent_type, row.mcp_server_url !== null);
    return {
      id: row.id,
      type: 'custom',
      name: row.name,
      is_own: true,
      purpose: null,
      permission_set: row.agent_type,
      modes: [],
      operations: heldOperations(operations),
      safety: flagsOf(profile),
      budget: budgetOf(row.agent_type),
      own: {
        instructions: (row.items ?? []).map(ruleOf),
        instructions_version: row.version,
        draft:
          draft === undefined
            ? null
            : {
                version_id: draft.version_id,
                version: draft.version,
                instructions: draft.items.map(ruleOf),
              },
        result_schema: row.result_schema ?? { type: 'object' },
        mcp_server_url: row.mcp_server_url,
        paused: row.paused,
        created_by: named(maker(row)),
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
        removed_at: row.removed_at?.toISOString() ?? null,
      },
      ...use(row.id),
    };
  });
}

/** What the design says of every own type, in the place of a purpose of its own. */
export const ownTypeWords = {
  started_by: [ownSubagentTypes.started_by],
  never: [
    'Hold an operation that asks for a release',
    'Propose, change or resume a standing approval',
    'Have the permission set of the Operator',
  ],
} as const;
