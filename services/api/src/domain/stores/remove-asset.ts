/** Removing an asset. What the capture plan still asks for becomes a gap again. Chapter 11 §5.5, 21 §25. */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { type Asset, findAsset, showAssets, usesOf } from './assets.ts';
import { dropCapture } from './capture-files.ts';
import { askedFor, inSlot } from './capture-plan.ts';
import { mustNotBeFrozen } from './listings.ts';
import { unseen } from './save-asset.ts';
import type { Wanted } from './slots.ts';

/** An experiment that is asked for or runs shows exactly the assets that a person said yes to. */
async function mustNotBeTested(ctx: ReadContext, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const held = await ctx.trx
    .selectFrom('store_experiments')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...ids])
    .where('state', 'in', ['waiting_release', 'in_review', 'running'])
    .limit(1)
    .executeTakeFirst();
  if (held !== undefined) {
    throw refuse.state(
      held.state.replaceAll('_', ' '),
      'A listing experiment shows it. It can be removed when that has ended.',
      'store.experiment_list',
    );
  }
}

/** What the plan asks for in its place once it is gone. Null: nothing, or another asset is there already. */
async function leavesGap(ctx: ReadContext, asset: Asset): Promise<Wanted | null> {
  const wanted = await askedFor(ctx, asset);
  if (wanted === undefined) return null;
  return (await inSlot(ctx, asset)).some(({ id }) => id !== asset.id) ? null : wanted;
}

/** Refuses what cannot be removed. Answers what becomes of it. */
async function removable(ctx: ReadContext, asset: Asset) {
  const uses = (await usesOf(ctx, [asset.id])).get(asset.id) ?? [];
  const draft = uses.find(({ waits }) => waits);
  if (draft !== undefined) {
    throw refuse.state(
      'in use',
      `The draft "${draft.name}" shows it and still waits. Decide that first.`,
      'draft.get',
    );
  }
  await mustNotBeTested(
    ctx,
    uses.flatMap(({ kind, record_id }) =>
      kind === 'experiment' && record_id !== null ? [String(record_id)] : [],
    ),
  );
  const wanted = await leavesGap(ctx, asset);
  if (asset.state === 'missing') {
    if (wanted !== null) {
      throw refuse.state(
        'missing',
        'There is no file, and the capture plan asks for one. Take it out of the plan.',
        'asset.capture_plan_save',
      );
    }
    return { wanted, uses };
  }
  if (asset.store !== null) {
    const { product_id, store, locale } = asset;
    await mustNotBeFrozen(ctx, { product_id, store, locale });
  }
  return { wanted, uses };
}

/** The capture behind the asset, unless something else keeps it. A capture belongs to its asset. */
async function captureOf(ctx: ReadContext, asset: Asset): Promise<string | null> {
  if (asset.file_id === null) return null;
  const other = await ctx.trx
    .selectFrom('assets')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('file_id', '=', asset.file_id)
    .where('id', '!=', asset.id)
    .limit(1)
    .executeTakeFirst();
  if (other !== undefined) return null;
  const file = await ctx.trx
    .selectFrom('files')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', asset.file_id)
    .where('kind', '=', 'capture')
    .executeTakeFirst();
  return file?.id ?? null;
}

export async function sayRemoval(ctx: ReadContext, id: string): Promise<string> {
  const asset = await findAsset(ctx, id);
  const { wanted } = await removable(ctx, asset);
  const [shown] = await showAssets(ctx, [asset]);
  const places = (shown?.where_used ?? []).map(({ name }) => name);
  const used = places.length === 0 ? '' : ` It stays in ${places.join(', ')}, where it was put before.`;
  const file =
    (await captureOf(ctx, asset)) === null ? '' : ' Its recording is deleted and cannot be brought back.';
  const left = wanted !== null ? ' The capture plan still asks for it, so it is shown as missing.' : '';
  return `Removes "${shown?.name ?? ''}".${file}${left}${used}`;
}

/** Answers whether the file went with it. */
export async function removeAsset(ctx: WriteContext, id: string): Promise<boolean> {
  const asset = await findAsset(ctx, id, true);
  const { wanted } = await removable(ctx, asset);
  const [shown] = await showAssets(ctx, [asset]);
  const { product_id } = asset;
  const capture = await captureOf(ctx, asset);
  if (wanted !== null) {
    await ctx.transition({
      table: 'assets',
      id,
      from: ['current', 'needs_update'],
      to: 'missing',
      set: {
        state_reason: 'It was removed, and the capture plan still asks for it.',
        file_id: null,
        video_url: null,
        // The sizes were those of the picture. The gap has the ones that the plan asks for.
        width_px: wanted.width_px,
        height_px: wanted.height_px,
        duration_seconds: null,
        shows_version: null,
        where_used: json([]),
        made_how: null,
        ai_made_or_edited: false,
        captured_by_run_id: null,
        source_id: null,
        demo_statement_by: null,
        demo_statement_by_via_login_id: null,
        demo_statement_at: null,
        ...unseen,
      },
    });
  } else {
    await ctx.trx.deleteFrom('assets').where('org_id', '=', ctx.orgId).where('id', '=', id).execute();
  }
  const fileDeleted = capture !== null && (await dropCapture(ctx, capture));
  ctx.record({ kind: 'asset', id, name: String(shown?.name ?? asset.kind), product_id });
  ctx.audit({ details: { kind: asset.kind, still_wanted: wanted !== null, file_deleted: fileDeleted } });
  return fileDeleted;
}
