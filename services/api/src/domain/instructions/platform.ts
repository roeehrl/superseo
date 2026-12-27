/**
 * The platform's own layers on the admin server: the locked safety layers and the base of each role. Their gate is
 * that of ../evaluations. Chapter 16 sections 3 and 11.2, chapter 18b section 5.11.
 */
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type { InstructionVersionState } from '@superseo/api-contract/manifest/machines/instruction_version';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { PlatformLayerKey, platformVersionSchema } from '@superseo/api-contract/ops/admin/instruction';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type RunRow, readRuns, runRows } from '../evaluations/comparisons.ts';
import { differenceOf, fromVersionOf, itemsOf, type StoredItem, tokensOfItems } from './items.ts';
import { platformGates } from './platform-gate.ts';
import { watchedUntil } from './platform-watch.ts';

export type PlatformVersion = Wire<z.output<typeof platformVersionSchema>>;

export interface PlatformLayer {
  readonly key: PlatformLayerKey;
  readonly locked: boolean;
  readonly agent_type: (typeof agentTypeKeys)[number] | null;
}

export function layerOf(key: PlatformLayerKey): PlatformLayer {
  const [kind, type] = key.split('.') as ['safety' | 'base', string];
  return {
    key,
    locked: kind === 'safety',
    agent_type: agentTypeKeys.find((one) => one === type) ?? null,
  };
}

/** Its name for the audit log: "base.drafter, version 4". */
export const versionName = (key: PlatformLayerKey, version: number): string => `${key}, version ${version}`;

export interface PlatformRow {
  readonly id: string;
  readonly instruction_id: string;
  readonly version: number;
  readonly state: InstructionVersionState;
  readonly items: readonly StoredItem[];
  readonly summary: string;
  readonly note: string;
  readonly diff: unknown;
  readonly author_identity_id: string | null;
  readonly author: string | null;
  readonly proposal_id: string | null;
  readonly eval_run_id: string | null;
  readonly override_reason: string | null;
  readonly made_current_at: Date | null;
  readonly created_at: Date;
}

const isLayer = ({ locked, agent_type }: PlatformLayer) => sql`i.org_id is null and i.layer = 'platform'
  and i.locked = ${locked} and i.agent_type is not distinct from ${agent_type}`;

/** Every version of a layer, the newest first. */
export async function platformRows(ctx: ReadContext, layer: PlatformLayer): Promise<PlatformRow[]> {
  const { rows } = await sql<PlatformRow>`
    select v.id, v.instruction_id, v.version, v.state, v.items, v.summary, v.note, v.diff, v.author_identity_id,
      s.email as author, v.proposal_id, v.eval_run_id, v.override_reason, v.made_current_at, v.created_at
    from instruction_versions v
    join instructions i on i.id = v.instruction_id
    left join platform_staff s on s.identity_id = v.author_identity_id
    where v.org_id is null and ${isLayer(layer)}
    order by v.version desc`.execute(ctx.trx);
  return rows.map((row) => ({ ...row, items: itemsOf(row.items) }));
}

/** The row of a layer, made where nobody has written it, and held until the transaction ends. */
export async function openPlatformLayer(ctx: WriteContext, layer: PlatformLayer): Promise<string> {
  await ctx.trx
    .insertInto('instructions')
    .values({
      id: ctx.ids.next(),
      org_id: null,
      layer: 'platform',
      locked: layer.locked,
      agent_type: layer.agent_type,
      created_at: ctx.now,
    })
    .onConflict((conflict) => conflict.constraint('instructions_one_key').doNothing())
    .execute();
  const { rows } = await sql<{ id: string }>`
    select i.id from instructions i where ${isLayer(layer)} for update`.execute(ctx.trx);
  const [found] = rows;
  if (found === undefined) throw new Error('A layer that was just made is not there');
  return found.id;
}

export const liveOf = (versions: readonly PlatformRow[]): PlatformRow | null =>
  versions.find(({ state }) => state === 'current') ?? null;

export function platformVersionOf(versions: readonly PlatformRow[], version: number): PlatformRow {
  const found = versions.find((one) => one.version === version);
  if (found === undefined) throw refuse.notFound('version of this layer');
  return found;
}

/** What a version is read against: the one that served before it, or the live one for one that never served. */
export function servedBefore(row: PlatformRow, versions: readonly PlatformRow[]): PlatformRow | null {
  if (row.made_current_at === null) return liveOf(versions);
  const from = fromVersionOf(row.diff);
  return (
    versions.find(({ version }) => version === from) ??
    versions.find((one) => one.version < row.version && one.made_current_at !== null) ??
    null
  );
}

/** Every id that a rule of this layer ever had is spent: a retired rule keeps its number. */
export function nextRuleId(key: PlatformLayerKey, versions: readonly PlatformRow[]): () => string {
  const start = `${key}.`;
  const used = versions
    .flatMap(({ items }) => items)
    .map(({ id }) => (id.startsWith(start) ? Number(id.slice(start.length)) : 0))
    .filter(Number.isSafeInteger);
  let last = Math.max(0, ...used);
  return () => {
    last += 1;
    return `${start}${last}`;
  };
}

/** Versions as every answer shows them. `versions` holds all of the layer. */
export async function showPlatformVersions(
  ctx: ReadContext,
  key: PlatformLayerKey,
  rows: readonly PlatformRow[],
  versions: readonly PlatformRow[],
): Promise<PlatformVersion[]> {
  const layer = layerOf(key);
  // 16 section 17: a version is made live on a run that it won, wherever the change comes from.
  const gates = await platformGates(ctx, layer, rows, liveOf(versions)?.id ?? null);
  const shown: PlatformVersion[] = [];
  for (const row of rows) {
    const gate = gates.get(row.id);
    if (gate === undefined) throw new Error(`The gate of the version ${row.id} was not read`);
    const before = servedBefore(row, versions);
    const { added, rewritten, retired, same } = differenceOf(before?.items ?? [], row.items);
    shown.push({
      id: row.id,
      layer: key,
      version: row.version,
      state: row.state,
      note: row.note,
      summary: row.summary,
      items: row.items.length,
      tokens: tokensOfItems(row.items),
      compared_with: before?.version ?? null,
      changes: {
        added: added.length,
        rewritten: rewritten.length,
        retired: retired.length,
        same,
      },
      saved_by: row.author,
      created_at: row.created_at,
      live_at: row.made_current_at,
      watched_until: watchedUntil(ctx, layer, row),
      proposal_id: row.proposal_id,
      gate,
      override_reason: row.override_reason,
    });
  }
  return shown;
}

/** Every comparison that was about this version, the newest first. */
export async function comparisonsAbout(ctx: ReadContext, id: string): Promise<RunRow[]> {
  return readRuns(
    await runRows(ctx)
      .where(sql<string>`e.candidate ->> 'instruction_version_id'`, '=', id)
      .orderBy('e.created_at', 'desc')
      .orderBy('e.id', 'desc')
      .execute(),
  );
}

/** Refuses a proposal that could not be what the layer changes from. */
export async function checkInstructionProposal(ctx: ReadContext, id: string): Promise<void> {
  const proposal = await ctx.trx
    .selectFrom('learning_proposals')
    .select(['state', 'target'])
    .where('id', '=', id)
    .where('org_id', 'is', null)
    .executeTakeFirst();
  if (proposal === undefined) {
    throw refuse.invalid('proposal_id', 'There is no such proposal of the platform.');
  }
  if (proposal.target !== 'instruction') {
    throw refuse.invalid('proposal_id', 'That proposal is about something else than an instruction layer.');
  }
  if (['rejected', 'rolled_back', 'expired'].includes(proposal.state)) {
    throw refuse.invalid('proposal_id', `That proposal is ${proposal.state.replace('_', ' ')}.`);
  }
}
