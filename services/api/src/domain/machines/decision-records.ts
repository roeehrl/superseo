/** The records that wait for a person's decision and may be decided by default. Chapter 21 section 26. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { MainOperationName } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { Values } from './side-fields.ts';

export const decisionKinds = [
  'plan_item',
  'campaign',
  'audience',
  'revision',
  'org_lesson',
  'prompt_set',
  'product_profile',
] as const;
export type DecisionKind = (typeof decisionKinds)[number];
export const isDecisionKind = (kind: string): kind is DecisionKind =>
  (decisionKinds as readonly string[]).includes(kind);

export interface DecisionRecord {
  readonly table:
    | 'plan_items'
    | 'campaigns'
    | 'audiences'
    | 'revisions'
    | 'org_lessons'
    | 'prompt_sets'
    | 'product_profile';
  /** The state it waits in. An open question of a profile waits in no state of its own. */
  readonly waitsIn: string | null;
  readonly becomes: string | null;
  /** The default that is not `wait`. */
  readonly action: 'accept' | 'apply' | 'release' | 'write_without';
  readonly nameColumn: string;
  /** The operation by which a person decides, which the default runs through where it has one. */
  readonly decidedBy: MainOperationName;
  /** What is still open when the undo is not. */
  readonly afterwards: MainOperationName | null;
}

export const decisionRecords: Readonly<Record<DecisionKind, DecisionRecord>> = {
  plan_item: {
    table: 'plan_items',
    waitsIn: 'proposed',
    becomes: 'accepted',
    action: 'accept',
    nameColumn: 'title',
    decidedBy: 'plan.item_accept',
    afterwards: 'plan.item_withdraw',
  },
  campaign: {
    table: 'campaigns',
    waitsIn: 'proposed',
    becomes: 'active',
    action: 'accept',
    nameColumn: 'name',
    decidedBy: 'campaign.confirm',
    afterwards: 'campaign.pause',
  },
  audience: {
    table: 'audiences',
    waitsIn: 'proposed',
    becomes: 'confirmed',
    action: 'accept',
    nameColumn: 'name',
    decidedBy: 'audience.confirm',
    afterwards: 'audience.save',
  },
  revision: {
    table: 'revisions',
    waitsIn: 'proposed',
    becomes: 'accepted',
    action: 'accept',
    nameColumn: 'subject',
    decidedBy: 'revision.accept',
    afterwards: 'revision.propose',
  },
  org_lesson: {
    table: 'org_lessons',
    waitsIn: 'proposed',
    becomes: 'applied',
    action: 'apply',
    nameColumn: 'statement',
    decidedBy: 'lesson.accept',
    afterwards: 'lesson.rollback',
  },
  prompt_set: {
    table: 'prompt_sets',
    waitsIn: 'waiting_release',
    becomes: 'released',
    action: 'release',
    nameColumn: 'version',
    decidedBy: 'approval.give',
    afterwards: 'sample.set_release',
  },
  product_profile: {
    table: 'product_profile',
    waitsIn: null,
    becomes: null,
    action: 'write_without',
    nameColumn: 'one_line',
    decidedBy: 'product.question_answer',
    afterwards: null,
  },
};

const byTable = new Map<string, DecisionRecord>(
  Object.values(decisionRecords).map((record) => [record.table, record]),
);

/** How a log and a list name the record. */
export function decisionName(table: string, row: Values): string {
  const column = byTable.get(table)?.nameColumn;
  const name = column === undefined ? '' : String(row[column] ?? '');
  return table === 'prompt_sets' ? `Version ${name}` : name;
}

const hour = 3_600_000;

/**
 * The wait that held for this record: from the time it entered the state it waits in, to `answer_by`. The
 * setting may have changed since, and the record keeps the wait it was asked with.
 */
export async function waitHoursOf(
  { trx, orgId }: Pick<PortCall<Trx>, 'trx' | 'orgId'>,
  table: string,
  kind: string,
  row: Values,
): Promise<number> {
  const waitsIn = byTable.get(table)?.waitsIn ?? null;
  const asked =
    waitsIn === null
      ? undefined
      : await trx
          .selectFrom('events')
          .select('at')
          .where('org_id', '=', orgId)
          .where('record_kind', '=', kind)
          .where('record_id', '=', String(row.id))
          .where('state_after', '=', waitsIn)
          .orderBy('number', 'desc')
          .limit(1)
          .executeTakeFirst();
  const from =
    asked?.at ??
    (row.release_requested_at as Date | null | undefined) ??
    (row.proposed_at as Date | null | undefined) ??
    (row.created_at as Date);
  const until = row.answer_by as Date | null;
  return until === null ? 0 : Math.max(0, Math.round((until.getTime() - from.getTime()) / hour));
}
