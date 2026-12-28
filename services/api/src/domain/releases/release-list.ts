/** What left under one standing approval or under all of them, what will, what was stopped and what was held. 18a section 8.11. */
import type { GuardrailCheckKey } from '@superseo/api-contract/manifest/guardrails';
import type { CheckResultState } from '@superseo/api-contract/manifest/machines/check_result';
import type { InputOf, MainData, Wire } from '@superseo/api-contract/ops';
import type standingContracts from '@superseo/api-contract/ops/main/standing';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import type { ApprovalRow } from '../release/index.ts';
import { recipientsOf } from '../release/payload.ts';
import { aboutTexts, tellRemoval } from './answered.ts';
import { findApproval, isTold, mainText, selectApprovals, showApprovals } from './approvals.ts';
import { showExamples } from './examples.ts';
import { idsIn } from './names.ts';
import { refsOfRows } from './standing-refs.ts';
import { findStanding } from './standings.ts';

type Answer = Wire<MainData<'standing.release_list'>>;
type Filter = InputOf<(typeof standingContracts)['operations']['standing.release_list']>;
type State = Filter['state'];
const states = ['left', 'leaves_later', 'cancelled', 'held'] as const satisfies readonly State[];

/** It was inside the scope of the one that is asked about, or of any, and that one did not release it. */
const wasHeld = (id: string | null): RawBuilder<boolean> =>
  id === null
    ? sql<boolean>`approvals.standing_approval_id is null`
    : sql<boolean>`approvals.standing_approval_id is distinct from ${id}::uuid`;

/** In which of the four a row of a standing approval is. Null: a second reader is still asked about it. */
const stateOf = (id: string | null): RawBuilder<State | null> => sql<State | null>`case
  when ${wasHeld(id)} then case when ${isTold} then 'held' end
  when approvals.state = 'used' or approvals.sends_done > 0 or approvals.sending_since is not null then 'left'
  when approvals.state = 'approved' and approvals.refused_at is null then 'leaves_later'
  else 'cancelled' end`;

/** The moment by which a row has its place: when it left or leaves, or when it was held for a person. */
const momentOfRow = (id: string | null): RawBuilder<Date> => sql<Date>`case
  when ${wasHeld(id)} then approvals.created_at
  when approvals.sends_done = 0 and approvals.sending_since is not null then approvals.sending_since
  else coalesce(approvals.leaves_at, approvals.created_at) end`;

const rowsOf = (ctx: ReadContext, id: string | null, productId: string | null) =>
  selectApprovals(ctx.trx, ctx.orgId)
    .where((eb) =>
      id === null
        ? eb.or([
            eb('approvals.standing_approval_id', 'is not', null),
            eb('approvals.held_under_id', 'is not', null),
          ])
        : eb.or([eb('approvals.standing_approval_id', '=', id), eb('approvals.held_under_id', '=', id)]),
    )
    .$if(productId !== null, (query) => query.where('approvals.product_id', '=', productId))
    .select([stateOf(id).as('release_state'), momentOfRow(id).as('moment')]);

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

type Listed = Pick<ApprovalRow, 'payload' | 'draft_version_id'>;

/** The whole texts, as they left: of the payload first, and of the draft where the payload names only its version. */
async function textsOf(ctx: ReadContext, rows: readonly Listed[]) {
  const ids = idsIn(rows.map(({ draft_version_id }) => draft_version_id));
  const versions = new Map(
    ids.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('draft_versions')
            .select(['id', 'body', 'fields'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', ids)
            .execute()
        ).map((version) => [version.id, version] as const),
  );
  return ({ payload, draft_version_id }: Listed) => {
    const held = payload as Readonly<Record<string, unknown>>;
    const version = versions.get(draft_version_id ?? '');
    const [first] = Array.isArray(held.messages) ? (held.messages as { subject?: unknown }[]) : [];
    const subject = [held.subject, first?.subject].find((one) => typeof one === 'string' && one !== '');
    return {
      body: mainText(held, version?.body ?? null),
      fields: (held.fields ?? version?.fields ?? null) as Record<string, unknown> | null,
      subject: (subject as string | undefined) ?? null,
    };
  };
}

/** What moderators said of those that a place removed: by the placement, the source of their words. */
async function removalsOf(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('placements')
    .innerJoin('venues', 'venues.id', 'placements.venue_id')
    .select([
      'placements.id',
      'placements.removed_at',
      'placements.removed_by_whom',
      'placements.removed_reason',
      'placements.removed_rule',
      'venues.name',
    ])
    .where('placements.org_id', '=', ctx.orgId)
    .where('placements.id', 'in', [...ids])
    .where('placements.removed_at', 'is not', null)
    .execute();
  return new Map(
    rows.flatMap((row) => {
      const source = tellRemoval(ctx, {
        placement_id: row.id,
        at: row.removed_at ?? ctx.now,
        by_whom: row.removed_by_whom,
        place: row.name,
        reason: row.removed_reason,
        rule: row.removed_rule,
      });
      return source === null ? [] : [[row.id, source] as const];
    }),
  );
}

export async function listReleases(ctx: ReadContext, input: Filter): Promise<Answer> {
  const { standing_approval_id, product_id, approval_id } = input;
  await mustBeThere(ctx, { product_id });
  const standing = standing_approval_id === undefined ? null : await findStanding(ctx, standing_approval_id);
  if (approval_id !== undefined) await findApproval(ctx, approval_id);
  const productId = product_id ?? ctx.productId;
  const all = () => ctx.trx.selectFrom(rowsOf(ctx, standing?.id ?? null, productId).as('item'));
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
    .$if(approval_id !== undefined, (query) => query.where('item.id', '=', approval_id ?? ''))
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
  const checks = await checksOf(ctx, idsIn(page.items.map(({ draft_version_id }) => draft_version_id)));
  const versions = await textsOf(ctx, page.items);
  const about = await aboutTexts(
    ctx,
    page.items.map(({ draft_version_id }) => draft_version_id),
  );
  const removals = await removalsOf(ctx, idsIn(shown.map(({ placement }) => placement?.id as string)));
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
          written_to:
            row.mailbox_id === null
              ? []
              : recipientsOf(row.payload as ReleasePayload).filter((address) => address.includes('@')),
          ...versions(row),
          answers: about(row.draft_version_id).answers,
          removal_source: removals.get(String(approval.placement?.id)) ?? null,
        },
      ];
    }),
    next_cursor: page.next_cursor,
    standing_approval:
      standing === null ? null : ((await refsOfRows(ctx, [standing])).get(standing.id) ?? null),
    counts,
  };
}
