/**
 * Which version of a platform layer serves: what a promotion asks before it, and what a rollback goes back to and
 * undoes. A playbook's is in ../evaluations/playbooks.ts. Chapter 16 sections 11.2 and 11.3, chapter 18b section 5.11.
 */
import { refuse } from '@superseo/api-contract/ops';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { rollBackProposals } from '../evaluations/playbooks.ts';
import { stopShadow } from '../models/shadows.ts';
import { storedDiff } from './items.ts';
import {
  layerOf,
  liveOf,
  type PlatformLayer,
  type PlatformRow,
  platformRows,
  platformVersionOf,
  servedBefore,
} from './platform.ts';
import { platformGates } from './platform-gate.ts';

export interface Asked {
  readonly layer: PlatformLayer['key'];
  readonly version: number;
  readonly eval_run_id?: string | undefined;
  readonly override_reason?: string | undefined;
}

export interface Change {
  readonly layer: PlatformLayer;
  readonly versions: readonly PlatformRow[];
  readonly from: PlatformRow | null;
  readonly next: PlatformRow;
}

/** What `instruction.promote` asks before a version goes live, for its question and for itself. */
export async function readPromotedLayer(
  ctx: ReadContext,
  { layer: key, version, eval_run_id, override_reason }: Asked,
): Promise<Change & { readonly isOverridden: boolean; readonly proposals: readonly ProposalWaiting[] }> {
  const layer = layerOf(key);
  // 24 section 5: a locked safety layer is the owner's. So is a reason in the place of a comparison (26 section 7.4).
  if (layer.locked || override_reason !== undefined) ctx.needRole('owner');
  const versions = await platformRows(ctx, layer);
  const next = platformVersionOf(versions, version);
  const from = liveOf(versions);
  const change = { layer, versions, from, next };
  if (next.state === 'current') return { ...change, isOverridden: false, proposals: [] };
  if (next.state === 'superseded') {
    throw refuse.state(
      'superseded',
      'A rollback makes the version before the live one live again. Save anything else as a new version.',
      'instruction.rollback',
    );
  }
  const gate = (await platformGates(ctx, layer, [next], from?.id ?? null)).get(next.id);
  if (gate === undefined) throw new Error(`The gate of the version ${next.id} was not read`);
  if (eval_run_id !== undefined && !gate.suites.some((suite) => suite.eval_run_id === eval_run_id)) {
    throw refuse.invalid(
      'eval_run_id',
      'It is not the last comparison of this version on a task that reads the layer.',
    );
  }
  if (!gate.is_met && !(gate.can_be_overridden && override_reason !== undefined)) {
    if (gate.lacks_shadow_run && gate.suites.every(({ is_met }) => is_met)) {
      throw refuse.state(
        'without its shadow run',
        `${gate.why}. Only a reason of the owner stands in for that.`,
      );
    }
    throw refuse.state(
      'not through its comparison',
      `${gate.why}.`,
      gate.comparison !== null && gate.comparison.finished_at === null
        ? 'evaluation.run_get'
        : 'evaluation.run',
    );
  }
  return { ...change, isOverridden: !gate.is_met, proposals: await proposalsWaiting(ctx, next) };
}

export type ProposalsBehind = Parameters<typeof rollBackProposals>[1];

/** That a proposal of the platform is behind a version: it came from it, or a comparison of it was for it. */
const isBehind = (id: string) => sql`l.org_id is null and (
      l.instruction_version_id = ${id}::uuid
      or l.id = (select v.proposal_id from instruction_versions v where v.id = ${id}::uuid)
      or l.eval_run_id in (select e.id from eval_runs e where e.candidate ->> 'instruction_version_id' = ${id})
    )`;

interface ProposalWaiting {
  readonly id: string;
  readonly shared_ref: string | null;
}

/** Those that still wait for a decision, which is this version going live. */
async function proposalsWaiting(ctx: ReadContext, { id }: PlatformRow): Promise<ProposalWaiting[]> {
  const { rows } = await sql<ProposalWaiting>`
    select l.id, l.shared_ref from learning_proposals l
    where ${isBehind(id)} and l.target = 'instruction' and l.state in ('proposed', 'compared')
    order by l.created_at, l.id`.execute(ctx.trx);
  return rows;
}

/**
 * Approves them, because `review.approve` sends the decision about an instruction here (21 section 21). An
 * organization whose lesson was behind one hears of it (16 section 9.4). Answers their ids.
 */
export async function approveProposals(
  ctx: WriteContext,
  proposals: readonly ProposalWaiting[],
  { versionId, reason }: { readonly versionId: string; readonly reason: string | null },
): Promise<string[]> {
  for (const { id, shared_ref } of proposals) {
    await ctx.transition({
      table: 'learning_proposals',
      id,
      from: ['proposed', 'compared'],
      to: 'approved',
      set: { instruction_version_id: versionId, decision_reason: reason },
      as: 'review.approve',
      event: 'proposal.approved',
    });
    if (shared_ref === null) continue;
    await ctx.enqueue({
      kind: 'knowledge.apply_change',
      payload: { learning_proposal_id: id },
      key: `knowledge.apply_change:${id}`,
    });
  }
  return proposals.map(({ id }) => id);
}

/** The approved proposals that a rollback undoes. */
async function proposalsBehind(ctx: ReadContext, { id }: PlatformRow): Promise<ProposalsBehind> {
  const { rows } = await sql<ProposalsBehind[number]>`
    select l.id, l.target from learning_proposals l
    where ${isBehind(id)} and l.state = 'approved'
    order by l.created_at, l.id`.execute(ctx.trx);
  return rows;
}

/** The version that `instruction.rollback` goes back from, the one that served before it, and what is undone. */
export async function readRollbackOfLayer(
  ctx: ReadContext,
  key: PlatformLayer['key'],
): Promise<Change & { readonly from: PlatformRow; readonly proposals: ProposalsBehind }> {
  const layer = layerOf(key);
  if (layer.locked) ctx.needRole('owner');
  const versions = await platformRows(ctx, layer);
  const from = liveOf(versions);
  if (from === null) {
    throw refuse.state('without a live version', 'There is nothing to go back from.', 'instruction.promote');
  }
  const next = servedBefore(from, versions);
  if (next === null) {
    throw refuse.state('on its first version', 'No version served before it.', 'instruction.draft_save');
  }
  return { layer, versions, from, next, proposals: await proposalsBehind(ctx, from) };
}

/** The shadow runs of versions of this layer that go on. */
export async function shadowsOf(ctx: ReadContext, versions: readonly PlatformRow[]): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('shadow_runs')
    .select('id')
    .where(
      'candidate_instruction_version_id',
      'in',
      versions.map(({ id }) => id),
    )
    .where('ended_at', 'is', null)
    .orderBy('started_at')
    .execute();
  return rows.map(({ id }) => id);
}

/**
 * Makes `next` the version that runs which start now read, and ends the shadow runs that were held against the one
 * before it. The caller holds the layer. The machine of chapter 21 section 25 is that of an organization's own
 * layers, with rows for its members, so the state is written here, as for the layer of a playbook.
 */
export async function putLayerInForce(
  ctx: WriteContext,
  { versions, from, next }: Change,
  set: { readonly override_reason?: string | null; readonly diff?: JsonObject } = {},
): Promise<string[]> {
  const ended = await shadowsOf(ctx, versions);
  for (const id of ended) await stopShadow(ctx, id);
  if (from !== null) {
    await ctx.trx
      .updateTable('instruction_versions')
      .set({ state: 'superseded' })
      .where('org_id', 'is', null)
      .where('id', '=', from.id)
      .execute();
  }
  const { diff, ...rest } = set;
  await ctx.trx
    .updateTable('instruction_versions')
    .set({
      state: 'current',
      made_current_at: ctx.now,
      ...rest,
      ...(diff === undefined ? {} : { diff: json(diff) }),
    })
    .where('org_id', 'is', null)
    .where('id', '=', next.id)
    .execute();
  await ctx.trx
    .updateTable('instructions')
    .set({ current_version_id: next.id })
    .where('org_id', 'is', null)
    .where('id', '=', next.instruction_id)
    .execute();
  return ended;
}

/** The difference that a version keeps once it serves: against the one that it took the place of. */
export const diffInService = ({ from, next }: Pick<Change, 'from' | 'next'>): JsonObject =>
  storedDiff(from, next.items);
