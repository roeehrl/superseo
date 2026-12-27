/** What left under one standing approval, what will, what was stopped and what was held. 18a section 8.11. */
import type { GuardrailCheckKey } from '@superseo/api-contract/manifest/guardrails';
import type { CheckResultState } from '@superseo/api-contract/manifest/machines/check_result';
import type { InputOf, MainData, Wire } from '@superseo/api-contract/ops';
import type standingContracts from '@superseo/api-contract/ops/main/standing';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import type { ApprovalRow } from '../release/index.ts';
import { recipientsOf } from '../release/payload.ts';
import { selectApprovals, showApprovals } from './approvals.ts';
import { showExamples } from './examples.ts';
import { idsIn } from './names.ts';
import { refsOfRows } from './standing-refs.ts';
import { findStanding, wasHeld } from './standings.ts';

type Answer = Wire<MainData<'standing.release_list'>>;
type Filter = InputOf<(typeof standingContracts)['operations']['standing.release_list']>;
type State = Filter['state'];
const states = ['left', 'leaves_later', 'cancelled', 'held'] as const satisfies readonly State[];

/** In which of the four a row of a standing approval is. Null: a second reader is still asked about it. */
const stateOf = (id: string): RawBuilder<State | null> => sql<State | null>`case
  when approvals.standing_approval_id is distinct from ${id}::uuid then case when ${wasHeld} then 'held' end
  when approvals.state = 'used' or approvals.sends_done > 0 or approvals.sending_since is not null then 'left'
  when approvals.state = 'approved' and approvals.refused_at is null then 'leaves_later'
  else 'cancelled' end`;

/** The moment by which a row has its place: when it left or leaves, or when it was held for a person. */
const momentOfRow = (id: string): RawBuilder<Date> => sql<Date>`case
  when approvals.standing_approval_id is distinct from ${id}::uuid then approvals.created_at
  when approvals.sends_done = 0 and approvals.sending_since is not null then approvals.sending_since
  else coalesce(approvals.leaves_at, approvals.created_at) end`;

const rowsOf = (ctx: ReadContext, id: string) =>
  selectApprovals(ctx.trx, ctx.orgId)
    .where((eb) =>
      eb.or([eb('approvals.standing_approval_id', '=', id), eb('approvals.held_under_id', '=', id)]),
    )
    .select([stateOf(id).as('release_state'), momentOfRow(id).as('moment')]);

async function placementsOf(ctx: ReadContext, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, Answer['items'][number]['placement']>();
  const rows = await ctx.trx
    .selectFrom('placements')
    .select([
      'id',
      'approval_id',
      'state',
      'url',
      'posted_at',
      'live_verified_at',
      'last_checked_at',
      'removed_at',
      'removed_by_whom',
      'removed_reason',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('approval_id', 'in', [...ids])
    .orderBy('posted_at', 'desc')
    .orderBy('id')
    .execute();
  return new Map(
    rows.map((row) => [
      row.approval_id ?? '',
      {
        id: row.id,
        state: row.state,
        url: row.url,
        posted_at: row.posted_at,
        seen_live_at: row.live_verified_at,
        last_checked_at: row.last_checked_at,
        removed:
          row.removed_at === null
            ? null
            : { at: row.removed_at, by_whom: row.removed_by_whom, reason: row.removed_reason },
      },
    ]),
  );
}

async function checksOf(ctx: ReadContext, versionIds: readonly string[]) {
  const examples = await showExamples(ctx, versionIds);
  return new Map(
    examples.map(({ id, checks }) => [
      id,
      checks.map(({ check, stands }) => ({
        check: check as GuardrailCheckKey,
        stands: stands as CheckResultState,
      })),
    ]),
  );
}

export async function listReleases(ctx: ReadContext, input: Filter): Promise<Answer> {
  const standing = await findStanding(ctx, input.standing_approval_id);
  const all = () => ctx.trx.selectFrom(rowsOf(ctx, standing.id).as('item'));
  const counted = await all()
    .select(({ fn }) => ['release_state', fn.countAll<string>().as('count')])
    .groupBy('release_state')
    .execute();
  const counts = Object.fromEntries(
    states.map((state) => [
      state,
      Number(counted.find(({ release_state }) => release_state === state)?.count ?? 0),
    ]),
  ) as Answer['counts'];
  const { since } = input;
  const rows = await all()
    .selectAll('item')
    .where('item.release_state', '=', input.state)
    .$if(since !== undefined, (query) => query.where('item.moment', '>=', new Date(since ?? 0)))
    .where(isAfter('item.moment', 'item.id', readCursor(input.cursor)))
    .orderBy('item.moment', 'desc')
    .orderBy('item.id', 'desc')
    .limit(input.limit + 1)
    .execute();
  const page = toPage(
    rows,
    input.limit,
    ({ moment, id }) => [moment, id],
    (row) => row,
  );
  const shown = await showApprovals(ctx, page.items as readonly ApprovalRow[]);
  const placements = await placementsOf(
    ctx,
    shown.map(({ id }) => String(id)),
  );
  const checks = await checksOf(ctx, idsIn(page.items.map(({ draft_version_id }) => draft_version_id)));
  const ref = (await refsOfRows(ctx, [standing])).get(standing.id);
  if (ref === undefined) throw new Error('A standing approval that was found has a sentence');
  return {
    items: page.items.flatMap((row, index) => {
      const approval = shown[index];
      if (approval === undefined || row.release_state === null) return [];
      return [
        {
          ...approval,
          release_state: row.release_state,
          left_at: row.release_state === 'left' ? row.moment : null,
          check_results: checks.get(row.draft_version_id ?? '') ?? [],
          placement: placements.get(row.id) ?? null,
          written_to:
            row.mailbox_id === null
              ? []
              : recipientsOf(row.payload as ReleasePayload).filter((address) => address.includes('@')),
        },
      ];
    }),
    next_cursor: page.next_cursor,
    standing_approval: ref,
    counts,
  };
}
