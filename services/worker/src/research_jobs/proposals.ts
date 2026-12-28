/**
 * What a run or a lesson puts into the ledger of the platform. Chapter 16 sections 5.4 and 10: a run never writes to
 * the shared knowledge. Each finding is a proposal that a person of the platform decides about.
 */
import type { WriteContext } from '@superseo/api/context';
import { waitingStates } from '@superseo/api/domain/knowledge/proposals';
import { isSame } from '@superseo/api/domain/venues/entry';
import { stored } from '@superseo/api/knowledge';
import {
  type ItemChangeInProposal,
  type ProposalEvidence,
  proposalDiffSchema,
  type SharedLessonRecord,
} from './shapes.ts';

export interface ToPropose {
  readonly kind: 'add' | 'edit' | 'merge' | 'retire' | 'dated_change' | 'lesson_record';
  readonly origin: 'scan' | 'verify' | 'watch' | 'triggered' | 'lesson';
  /** Null for a lesson: the platform's row names no run of an organization. */
  readonly run_id: string | null;
  readonly shared_ref?: string;
  readonly knowledge_item_id: string | null;
  readonly changes: readonly ItemChangeInProposal[];
  readonly record?: SharedLessonRecord;
  readonly note?: string;
  readonly weakened_by?: string;
  readonly evidence: readonly ProposalEvidence[];
}

const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** Null where the same change waits already. Two proposals to add are the same by their title. */
export async function propose(ctx: WriteContext, given: ToPropose): Promise<string | null> {
  const diff = proposalDiffSchema.parse({
    changes: given.changes,
    note: (given.note ?? '').trim().slice(0, 2000),
    weakened_by: (given.weakened_by ?? '').trim().slice(0, 2000),
    record: given.record ?? null,
  });
  if (given.changes.length > 0) {
    const waiting = await ctx.trx
      .selectFrom('learning_proposals')
      .select('diff')
      .where('org_id', 'is', null)
      .where('target', '=', 'knowledge')
      .where('state', 'in', [...waitingStates])
      .execute();
    const same = waiting.some((row) => {
      const { changes } = proposalDiffSchema.parse(row.diff);
      const says = (all: readonly ItemChangeInProposal[]) =>
        all.map((change) =>
          change.action === 'add'
            ? { add: change.values.title.trim().toLowerCase(), surface: change.values.surface }
            : change.action === 'edit'
              ? { edit: change.knowledge_item_id, values: change.values }
              : { retire: change.knowledge_item_id, reason: change.reason },
        );
      return isSame(asJson(says(changes)), asJson(says(diff.changes)));
    });
    if (same) return null;
  }
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('learning_proposals')
    .values({
      id,
      org_id: null,
      kind: given.kind,
      target: 'knowledge',
      scope: 'platform',
      origin: given.origin,
      origin_run_id: given.run_id,
      shared_ref: given.shared_ref ?? null,
      knowledge_item_id: given.knowledge_item_id,
      diff: stored(diff),
      evidence: stored(given.evidence),
      created_at: ctx.now,
    })
    .execute();
  await ctx.created({ table: 'learning_proposals', id, state: 'proposed' });
  return id;
}

/** Whether a run has written already, so that its second try leaves everything as it is. */
export async function hasProposed({ trx }: WriteContext, runId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('learning_proposals')
    .select('id')
    .where('org_id', 'is', null)
    .where('origin_run_id', '=', runId)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
