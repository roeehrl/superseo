/**
 * `decision.list`: what waits for a person, with when it will be decided and how, and what was decided by
 * default, with whether that can still be undone. Read from the records themselves. Chapter 21 section 26.
 */

import type { MainOperationName } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import { type DecisionKind, decisionKinds, decisionName, decisionRecords } from './decision-records.ts';
import type { InOrg } from './in-org.ts';
import { canUndo } from './undo-decision.ts';

interface Listed {
  readonly record_kind: DecisionKind;
  readonly record_id: string;
  /** The open question of a profile, and null for every other record. */
  readonly question_id: string | null;
  readonly name: string;
  readonly product_id: string | null;
  readonly state: string;
  readonly answer_by: Date | null;
}
export interface WaitingDecision extends Listed {
  /** What happens at `answer_by`. `wait`: nothing, and it goes on waiting for a person. */
  readonly default_action: 'accept' | 'apply' | 'release' | 'write_without' | 'wait';
  readonly decided_by: MainOperationName;
}
export interface DefaultedDecision extends Listed {
  readonly defaulted_at: Date;
  readonly can_undo: boolean;
  /** `decision.undo` while it is open, and what is left to do after that. */
  readonly operation: MainOperationName | null;
}
export interface Decisions {
  /** The one that is decided first comes first, and what waits for ever comes last. */
  readonly waiting: readonly WaitingDecision[];
  /** The newest first. */
  readonly defaulted: readonly DefaultedDecision[];
}

export interface DecisionFilter {
  readonly product_id?: string | undefined;
  /** Only what was decided by default at this time or after it, such as the week of a review. */
  readonly defaulted_since?: Date | undefined;
  /** The most rows of each of the two lists. */
  readonly limit?: number | undefined;
}

type Row = Readonly<Record<string, unknown>> & { readonly id: string; readonly state: string };
const date = (value: unknown): Date | null =>
  value === null || value === undefined ? null : new Date(value as Date);

const listed = (kind: DecisionKind, row: Row): Listed => ({
  record_kind: kind,
  record_id: row.id,
  question_id: null,
  name: decisionName(decisionRecords[kind].table, row),
  product_id: (row.product_id as string | null) ?? null,
  state: row.state,
  answer_by: date(row.answer_by),
});

interface QuestionRow {
  readonly id: string;
  readonly product_id: string;
  readonly question_id: string;
  readonly question: string;
  readonly answer_by: string | null;
  readonly defaulted_at: string | null;
}

/** The open questions of the newest version of each profile. */
async function openQuestions(at: InOrg, { product_id }: DecisionFilter): Promise<QuestionRow[]> {
  const { rows } = await sql<QuestionRow>`
    select p.id, p.product_id, q ->> 'id' as question_id, q ->> 'question' as question,
      q ->> 'answer_by' as answer_by, q ->> 'defaulted_at' as defaulted_at
    from product_profile p cross join jsonb_array_elements(p.questions) q
    where p.org_id = ${at.orgId} and q ->> 'answered_at' is null and (${product_id ?? null}::uuid is null or p.product_id = ${product_id ?? null})
      and p.version = (select max(n.version) from product_profile n where n.org_id = p.org_id and n.product_id = p.product_id)`.execute(
    at.trx,
  );
  return rows;
}

export async function listDecisions(at: InOrg, filter: DecisionFilter = {}): Promise<Decisions> {
  const { product_id = null, defaulted_since = null, limit = 100 } = filter;
  const waiting: WaitingDecision[] = [];
  const defaulted: DefaultedDecision[] = [];
  for (const kind of decisionKinds) {
    const { table, waitsIn, decidedBy, afterwards } = decisionRecords[kind];
    if (waitsIn === null) continue;
    const mine = sql`org_id = ${at.orgId} and (${product_id}::uuid is null or product_id = ${product_id})`;
    const open = await sql<Row>`
      select * from ${sql.table(table)} where state = ${waitsIn} and ${mine}
      order by answer_by nulls last, id limit ${limit}`.execute(at.trx);
    for (const row of open.rows) {
      const default_action = (row.default_action ?? 'wait') as WaitingDecision['default_action'];
      waiting.push({ ...listed(kind, row), default_action, decided_by: decidedBy });
    }
    const taken = await sql<Row>`
      select * from ${sql.table(table)} where defaulted_at is not null and ${mine}
        and (${defaulted_since}::timestamptz is null or defaulted_at >= ${defaulted_since})
      order by defaulted_at desc, id limit ${limit}`.execute(at.trx);
    for (const row of taken.rows) {
      const can_undo = await canUndo(at, kind, row);
      const operation = can_undo ? 'decision.undo' : afterwards;
      defaulted.push({
        ...listed(kind, row),
        defaulted_at: date(row.defaulted_at) as Date,
        can_undo,
        operation,
      });
    }
  }
  for (const row of await openQuestions(at, filter)) {
    const about = {
      record_kind: 'product_profile',
      record_id: row.id,
      question_id: row.question_id,
      name: row.question,
      product_id: row.product_id,
      state: 'open',
      answer_by: date(row.answer_by),
    } as const;
    const { action, decidedBy } = decisionRecords.product_profile;
    const at = date(row.defaulted_at);
    if (at === null) waiting.push({ ...about, default_action: action, decided_by: decidedBy });
    else if (defaulted_since === null || at >= defaulted_since) {
      defaulted.push({ ...about, defaulted_at: at, can_undo: false, operation: decidedBy });
    }
  }
  const decidedAt = ({ default_action, answer_by }: WaitingDecision) =>
    default_action === 'wait' || answer_by === null ? Number.POSITIVE_INFINITY : answer_by.getTime();
  const order = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  return {
    waiting: waiting.sort((a, b) => order(decidedAt(a), decidedAt(b))).slice(0, limit),
    defaulted: defaulted.sort((a, b) => b.defaulted_at.getTime() - a.defaulted_at.getTime()).slice(0, limit),
  };
}
