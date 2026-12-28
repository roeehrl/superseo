/** An asset as every answer shows it: what it is, its check, how it was made and where it is used. Chapter 11 §5.5. */
import type { AssetState } from '@superseo/api-contract/manifest/machines/asset';
import type { FileState } from '@superseo/api-contract/manifest/machines/file';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import { type AssetKind, assetPlaceSchema, type assetSchema } from '@superseo/api-contract/ops/main/asset';
import type { Assets } from '@superseo/db';
import { storedFlagShape } from '@superseo/guardrails/shapes';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { storeName } from './names.ts';

export type Asset = Selectable<Assets>;
type ShownAsset = Wire<z.output<typeof assetSchema>>;

/**
 * Whether a draft or a variant may show it: there is a file, and it passed its demo-data check, whose result nobody
 * can accept (23 section 6). One that needs an update still shows demo data. An experiment asks for more, and says so.
 */
export const canBeUsed = ({
  state,
  demo_check_result,
}: Pick<Asset, 'state' | 'demo_check_result'>): boolean =>
  state !== 'missing' && demo_check_result === 'pass';

type Use = ShownAsset['where_used'][number];

/** The row, for a caller who may see its product. A change locks it. */
export async function findAsset(ctx: ReadContext, id: string, lock = false): Promise<Asset> {
  let query = ctx.trx.selectFrom('assets').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const asset = await query.executeTakeFirst();
  if (asset === undefined) throw refuse.notFound('asset');
  ctx.inScope(asset.product_id);
  return asset;
}

/** The drafts that wait, as the guardrails count them: the text of one of these can still go out. */
export const waitingDraftStates = [
  'drafting',
  'flagged',
  'ready',
  'waiting_approval',
  'approved',
  'stale',
] as const;

const anyOf = (ids: readonly string[]): RawBuilder<unknown> => sql`any(${[...ids]}::uuid[])`;

interface FoundUse {
  asset_id: string;
  kind: 'draft' | 'experiment';
  name: string;
  url: string | null;
  record_id: string;
  waits: boolean;
}

/**
 * The drafts whose newest version holds the asset, or whose waiting request does, and the experiments with a
 * variant that has it. A variant of `store_experiments.variants` names its assets in `asset_ids`.
 */
export async function usesOf(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, Use[]>> {
  const uses = new Map<string, Use[]>();
  if (ids.length === 0) return uses;
  const { rows } = await sql<FoundUse>`
    select held.asset_id, 'draft' as kind, coalesce(nullif(d.title, ''), 'A draft') as name, p.url, d.id as record_id,
      d.state = any(${[...waitingDraftStates]}) as waits, d.created_at
    from drafts d
    join lateral (
      select distinct asset_id from draft_versions v, unnest(v.asset_ids) as asset_id
      where v.org_id = d.org_id and v.draft_id = d.id and v.asset_ids && ${[...ids]}::uuid[]
        and (v.version = (select max(last.version) from draft_versions last
               where last.org_id = d.org_id and last.draft_id = d.id)
          or exists (select from approvals a where a.org_id = d.org_id and a.draft_version_id = v.id
               and a.state in ('pending', 'approved')))) held on held.asset_id = ${anyOf(ids)}
    left join lateral (
      select placed.url from placements placed join draft_versions sent
        on sent.org_id = placed.org_id and sent.id = placed.draft_version_id
      where placed.org_id = d.org_id and sent.draft_id = d.id
      order by placed.posted_at desc, placed.id limit 1) p on true
    where d.org_id = ${ctx.orgId} and d.state <> 'discarded'
    union all
    select asked.id, 'experiment', e.store || ' ' || e.element, null, e.id, false, e.created_at
    from store_experiments e
    join unnest(${[...ids]}::uuid[]) as asked(id) on exists (
      select from jsonb_array_elements(e.variants) as variant where variant -> 'asset_ids' ? asked.id::text)
    where e.org_id = ${ctx.orgId}
    order by created_at desc, record_id`.execute(ctx.trx);
  for (const { asset_id, kind, name, url, record_id, waits } of rows) {
    const shown: Use =
      kind === 'draft'
        ? { kind, name, url, record_id, waits }
        : { kind, name: experimentName(name), url, record_id, waits };
    uses.set(asset_id, [...(uses.get(asset_id) ?? []), shown]);
  }
  return uses;
}

const experimentName = (storeAndElement: string): string => {
  const [store = '', element = ''] = storeAndElement.split(' ');
  return `The test of the ${element} in ${storeName(store)}`;
};

/** `assets.where_used` as it is stored, for the code that adds to it. */
export const storedPlaces = z.array(assetPlaceSchema);

const kindNames: Readonly<Record<AssetKind, string>> = {
  screenshot: 'Screenshot',
  preview_video: 'Preview video',
  icon: 'Icon',
  feature_graphic: 'Feature graphic',
  promo_tile: 'Promo tile',
  social_preview: 'Social preview',
  press_kit: 'Press kit',
  demo_recording: 'Demo recording',
};

const readBeside = (ctx: ReadContext, assets: readonly Asset[]) =>
  ctx.trx
    .selectFrom('assets')
    .leftJoin('files', (join) =>
      join.onRef('files.org_id', '=', 'assets.org_id').onRef('files.id', '=', 'assets.file_id'),
    )
    .leftJoin('capture_scripts', (join) =>
      join
        .onRef('capture_scripts.org_id', '=', 'assets.org_id')
        .onRef('capture_scripts.id', '=', 'assets.capture_script_id'),
    )
    .leftJoin('plan_items', (join) =>
      join
        .onRef('plan_items.org_id', '=', 'assets.org_id')
        .onRef('plan_items.id', '=', 'assets.plan_item_id'),
    )
    .leftJoin('guardrail_checks as check', (join) =>
      join
        .onRef('check.org_id', '=', 'assets.org_id')
        .onRef('check.asset_id', '=', 'assets.id')
        .on('check.check_key', '=', 'demo_data'),
    )
    .select([
      'assets.id',
      'files.name as file_name',
      'files.content_type',
      'files.size_bytes',
      'files.state as file_state',
      'files.created_at as file_created_at',
      'files.made_by',
      'files.made_via_login_id',
      'capture_scripts.scene',
      'capture_scripts.name as scene_name',
      'plan_items.title as plan_title',
      'check.result as check_result',
      'check.flags',
      'check.not_run_reason',
    ])
    .where('assets.org_id', '=', ctx.orgId)
    .where(
      'assets.id',
      'in',
      assets.map(({ id }) => id),
    )
    .execute();
type Beside = Awaited<ReturnType<typeof readBeside>>[number];

const makerOf = (asset: Asset, beside: Beside): ActorRef => {
  if (asset.made_how === 'uploaded') {
    return { by: asset.demo_statement_by, via: asset.demo_statement_by_via_login_id };
  }
  return asset.captured_by_run_id === null
    ? { by: beside.made_by, via: beside.made_via_login_id }
    : { run: asset.captured_by_run_id };
};

/** Null while there is nothing to look at. The reasons are those of the last check, and not of one before it. */
function showCheck(
  asset: Asset,
  { check_result, flags, not_run_reason }: Beside,
  named: Awaited<ReturnType<typeof actorsOf>>,
): ShownAsset['check'] {
  if (asset.state === 'missing') return null;
  const result = asset.demo_check_result as NonNullable<ShownAsset['check']>['result'];
  const found = check_result === result ? z.array(storedFlagShape).parse(flags ?? []) : [];
  const why = check_result === result && result === 'not_run' ? not_run_reason : null;
  return {
    result,
    checked_at: asset.demo_checked_at,
    reasons: [...found.map(({ text }) => text), ...(why === null ? [] : [why])],
    seen:
      asset.demo_seen_at === null
        ? null
        : { by: named({ by: asset.demo_seen_by, via: null }), at: asset.demo_seen_at },
  };
}

function showAsset(
  asset: Asset,
  beside: Beside,
  uses: readonly Use[],
  named: Awaited<ReturnType<typeof actorsOf>>,
): ShownAsset {
  const scene =
    asset.capture_script_id === null || beside.scene === null
      ? null
      : { id: asset.capture_script_id, scene: beside.scene, name: beside.scene_name ?? '' };
  const kind = asset.kind as AssetKind;
  const how = asset.made_how as 'captured' | 'uploaded' | null;
  const places = storedPlaces.parse(asset.where_used);
  return {
    id: asset.id,
    product_id: asset.product_id,
    kind,
    name: asset.name || scene?.name || beside.file_name || kindNames[kind],
    store: asset.store,
    store_size: asset.store_size,
    locale: asset.locale,
    place: asset.place,
    width_px: asset.width_px,
    height_px: asset.height_px,
    duration_seconds: asset.duration_seconds,
    file:
      asset.file_id === null || beside.file_name === null
        ? null
        : {
            id: asset.file_id,
            name: beside.file_name,
            content_type: beside.content_type ?? '',
            size_bytes: beside.size_bytes === null ? null : Number(beside.size_bytes),
            state: beside.file_state as FileState,
          },
    video_url: asset.video_url,
    state: asset.state as AssetState,
    state_reason: asset.state_reason,
    shows_version: asset.shows_version,
    check: showCheck(asset, beside, named),
    can_be_used: canBeUsed(asset),
    where_used: [
      ...places.map(
        ({ kind: place, name, url = null }): Use => ({
          kind: place,
          name,
          url,
          record_id: null,
          waits: false,
        }),
      ),
      ...uses,
    ],
    made:
      how === null
        ? null
        : {
            how,
            by: named(makerOf(asset, beside)),
            at: asset.demo_statement_at ?? beside.file_created_at ?? asset.created_at,
            ai_made_or_edited: asset.ai_made_or_edited,
            demo_statement: asset.demo_statement_at !== null,
            scene,
            run_id: asset.captured_by_run_id,
            source_id: asset.source_id,
          },
    plan_item:
      asset.plan_item_id === null || beside.plan_title === null
        ? null
        : { id: asset.plan_item_id, title: beside.plan_title },
    created_at: asset.created_at,
    updated_at: asset.updated_at,
  };
}

/** In the order of `assets`. */
export async function showAssets(ctx: ReadContext, assets: readonly Asset[]): Promise<ShownAsset[]> {
  if (assets.length === 0) return [];
  const beside = new Map((await readBeside(ctx, assets)).map((row) => [row.id, row] as const));
  const uses = await usesOf(
    ctx,
    assets.map(({ id }) => id),
  );
  const besideOf = (id: string): Beside => {
    const row = beside.get(id);
    if (row === undefined) throw new Error(`The asset ${id} went while it was read`);
    return row;
  };
  const named = await actorsOf(
    ctx,
    assets.flatMap((asset) => [makerOf(asset, besideOf(asset.id)), { by: asset.demo_seen_by, via: null }]),
  );
  return assets.map((asset) => showAsset(asset, besideOf(asset.id), uses.get(asset.id) ?? [], named));
}
