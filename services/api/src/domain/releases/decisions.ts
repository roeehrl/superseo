/** What waits for a person's decision, and what was decided without one. Chapter 28 section 4, 21 section 26. */
import type { DefaultAction } from '@superseo/api-contract/manifest/machines/decision';
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { decisionSchema } from '@superseo/api-contract/ops/main/decision';
import type { MainOperationName } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { type DecisionKind, decisionRecords, isDecisionKind } from '../machines/decision-records.ts';
import { type DefaultedDecision, listDecisions, type WaitingDecision } from '../machines/list-decisions.ts';
import { idsIn } from './names.ts';

export type ShownDecision = Wire<z.output<typeof decisionSchema>>;

/** One decision by the record it is about, and an open question of a product by its id in the profile. */
export interface DecisionRef {
  readonly record_kind: DecisionKind;
  readonly record_id: string;
  readonly question_id: string | null;
}

/** The id that `decision.list` answers and `decision.undo` takes. The words are those of the rows. */
export const decisionId = ({ record_kind, record_id, question_id }: DecisionRef): string =>
  [record_kind, record_id, ...(question_id === null ? [] : [encodeURIComponent(question_id)])].join(':');

export function readDecisionId(id: string): DecisionRef {
  const [record_kind = '', record_id = '', question] = id.split(':');
  if (!isDecisionKind(record_kind) || !z.uuid().safeParse(record_id).success) {
    throw refuse.invalid('decision_id', 'Give the id of a decision, as decision.list answers it.');
  }
  return {
    record_kind,
    record_id,
    question_id: question === undefined ? null : decodeURIComponent(question),
  };
}

const becomes: Readonly<Record<Exclude<DefaultAction, 'wait'>, string>> = {
  accept: 'accepts it',
  apply: 'applies it',
  release: 'releases it',
  write_without: 'writes without the claim',
};
const became: Readonly<Record<Exclude<DefaultAction, 'wait'>, string>> = {
  accept: 'accepted it',
  apply: 'applied it',
  release: 'released it',
  write_without: 'wrote without the claim',
};

const neverDecided = 'It waits for a person. The platform never decides it by itself.';

function whatWaits({ default_action, answer_by }: WaitingDecision): string {
  if (default_action === 'wait' || answer_by === null) return neverDecided;
  return `If nobody answers by ${answer_by.toISOString()}, the platform ${becomes[default_action]}.`;
}

/** When the records were proposed or asked. */
async function askedAt(ctx: ReadContext, refs: readonly DecisionRef[]): Promise<ReadonlyMap<string, Date>> {
  const found = new Map<string, Date>();
  for (const kind of new Set(refs.map(({ record_kind }) => record_kind))) {
    const ids = idsIn(
      refs.filter(({ record_kind }) => record_kind === kind).map(({ record_id }) => record_id),
    );
    const { rows } = await sql<{ id: string; created_at: Date }>`
      select id, created_at from ${sql.table(decisionRecords[kind].table)}
      where org_id = ${ctx.orgId} and id = any(${ids}::uuid[])`.execute(ctx.trx);
    for (const { id, created_at } of rows) found.set(id, created_at);
  }
  return found;
}

/**
 * The operation by which a person decides now. A version of a prompt set is released by the yes for its request. One
 * that has none, because its default closed it and was undone since, is asked for again first. Chapter 21 section 23.
 */
export async function decidersOf(
  ctx: ReadContext,
  refs: readonly Pick<DecisionRef, 'record_kind' | 'record_id'>[],
): Promise<(ref: Pick<DecisionRef, 'record_kind' | 'record_id'>) => MainOperationName> {
  const ids = idsIn(
    refs.filter(({ record_kind }) => record_kind === 'prompt_set').map(({ record_id }) => record_id),
  );
  const { rows } =
    ids.length === 0
      ? { rows: [] }
      : await sql<{ id: string }>`
          select s.id from prompt_sets s
          where s.org_id = ${ctx.orgId} and s.id = any(${ids}::uuid[]) and exists (
            select from approvals a where a.org_id = s.org_id and a.state = 'pending'
              and (a.id = s.approval_id or (a.record_kind = 'prompt_set' and a.record_id = s.id)))`.execute(
          ctx.trx,
        );
  const asked = new Set(rows.map(({ id }) => id));
  return ({ record_kind, record_id }) =>
    record_kind === 'prompt_set' && !asked.has(record_id)
      ? 'sample.set_release'
      : decisionRecords[record_kind].decidedBy;
}

/** Both lists as a page shows them, in their order. */
export async function showDecisions(
  ctx: ReadContext,
  lists: { readonly waiting: readonly WaitingDecision[]; readonly defaulted: readonly DefaultedDecision[] },
): Promise<ShownDecision[]> {
  const all = [...lists.waiting, ...lists.defaulted];
  const productIds = idsIn(all.map(({ product_id }) => product_id));
  const products = new Map(
    productIds.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('products')
            .select(['id', 'name'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', productIds)
            .execute()
        ).map((product) => [product.id, product] as const),
  );
  const asked = await askedAt(ctx, all);
  const deciderOf = await decidersOf(ctx, lists.waiting);
  const shared = (row: WaitingDecision | DefaultedDecision) => ({
    id: decisionId(row),
    record_kind: row.record_kind,
    record_id: row.record_id,
    question_id: row.question_id,
    title: row.name,
    product_id: row.product_id,
    product: products.get(row.product_id ?? '') ?? null,
    record_state: row.state,
    asked_at: asked.get(row.record_id) ?? null,
    answer_by: row.answer_by,
  });
  return [
    ...lists.waiting.map((row) => ({
      ...shared(row),
      state: 'waiting' as const,
      default_action: row.default_action,
      says: whatWaits(row),
      decided_by: deciderOf(row),
      defaulted_at: null,
      can_undo: false,
      operation: deciderOf(row),
    })),
    ...lists.defaulted.map((row) => ({
      ...shared(row),
      state: 'decided_by_default' as const,
      default_action: null,
      says: `Nobody answered, so the platform ${became[decisionRecords[row.record_kind].action]} at ${row.defaulted_at.toISOString()}.${row.can_undo ? '' : ' It can no longer be undone.'}`,
      decided_by: null,
      defaulted_at: row.defaulted_at,
      can_undo: row.can_undo,
      operation: row.operation,
    })),
  ];
}

export async function waitHours(ctx: ReadContext): Promise<number> {
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select('default_wait_hours')
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return settings.default_wait_hours;
}

/** More than any organization has open. Beyond it the list says that there is more. */
const everyOne = 5000;

const cursorShape = z.tuple([z.string(), z.string().nullable(), z.string()]);
const cursorOf = (row: ShownDecision): string =>
  Buffer.from(
    JSON.stringify([row.state, momentIn(row), String(row.id)] satisfies z.input<typeof cursorShape>),
  ).toString('base64url');

function readPlace(cursor: string | undefined) {
  if (cursor === undefined) return null;
  try {
    const [state, at, id] = cursorShape.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { state, at, id };
  } catch {
    throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
  }
}

/** The moment by which a decision has its place in the list. Null: it waits for ever. */
function momentIn(row: ShownDecision): string | null {
  const at =
    row.state === 'waiting' ? (row.default_action === 'wait' ? null : row.answer_by) : row.defaulted_at;
  return at === null ? null : new Date(at).toISOString();
}

interface Place {
  readonly state: string;
  readonly at: string | null;
  readonly id: string;
}
/** The order of the list: what is decided first, what waits for ever, and then what was decided, newest first. */
function inOrder(a: Place, b: Place): number {
  if (a.state !== b.state) return a.state === 'waiting' ? -1 : 1;
  if (a.at !== b.at) {
    if (a.at === null) return 1;
    if (b.at === null) return -1;
    return (a.at < b.at ? -1 : 1) * (a.state === 'waiting' ? 1 : -1);
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The page after a cursor. What was decided or answered since the page before is left out of the next one, and
 * nothing is shown twice: the cursor holds the place of the last row and no number.
 */
export async function pageOfDecisions(
  ctx: ReadContext,
  filter: {
    readonly product_id?: string | undefined;
    readonly state?: 'waiting' | 'decided_by_default' | undefined;
    readonly defaulted_since?: string | undefined;
    readonly cursor?: string | undefined;
    readonly limit: number;
  },
): Promise<Wire<MainData<'decision.list'>>> {
  const after = readPlace(filter.cursor);
  const lists = await listDecisions(ctx.trx, {
    product_id: filter.product_id,
    defaulted_since: filter.defaulted_since === undefined ? undefined : new Date(filter.defaulted_since),
    limit: everyOne,
  });
  const shown = await showDecisions(ctx, {
    waiting: filter.state === 'decided_by_default' ? [] : lists.waiting,
    defaulted: filter.state === 'waiting' ? [] : lists.defaulted,
  });
  const placed = shown
    .map((row) => ({ row, place: { state: row.state, at: momentIn(row), id: String(row.id) } }))
    .sort((a, b) => inOrder(a.place, b.place))
    .filter(({ place }) => after === null || inOrder(after, place) < 0)
    .map(({ row }) => row);
  const items = placed.slice(0, filter.limit);
  const last = items.at(-1);
  return {
    items,
    next_cursor: placed.length > items.length && last !== undefined ? cursorOf(last) : null,
    waiting: lists.waiting.length,
    decided_by_default: lists.defaulted.length,
    default_wait_hours: await waitHours(ctx),
  };
}
