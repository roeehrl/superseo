/** Changing the capture plan, and the assets that it asks for. Chapter 11 section 5.5, chapter 21 section 25. */
import { refuse } from '@superseo/api-contract/ops';
import type { captureSceneInputSchema } from '@superseo/api-contract/ops/main/asset';
import { type CaptureScripts, json } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import type { WriteContext } from '../../context.ts';
import { canonicalJson } from '../../pipeline/canonical.ts';
import { about, type Product } from '../products/index.ts';
import { usesOf } from './assets.ts';
import { findDemoSource, showPlan, storedSizes } from './capture.ts';
import { type OfPlan, slotOf, type Wanted, wantedOf } from './slots.ts';

type SceneInput = z.output<typeof captureSceneInputSchema>;
type Script = Selectable<CaptureScripts>;

const slotColumns = [
  'id',
  'state',
  'capture_script_id',
  'kind',
  'store',
  'store_size',
  'locale',
  'width_px',
  'height_px',
] as const;

type Reading = Pick<WriteContext, 'trx' | 'orgId'>;

/** What the plan asks for in the slot of this asset. Undefined: it asks for no such file. */
export async function askedFor(ctx: Reading, asset: OfPlan): Promise<Wanted | undefined> {
  if (asset.capture_script_id === null) return undefined;
  const script = await ctx.trx
    .selectFrom('capture_scripts')
    .select(['id', 'sizes', 'languages'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', asset.capture_script_id)
    .executeTakeFirst();
  if (script === undefined) return undefined;
  const wanted = wantedOf(script.id, storedSizes.parse(script.sizes), script.languages);
  return wanted.find((one) => slotOf(one) === slotOf(asset));
}

/** The assets of one slot of the plan, the gap first and then the newest. */
export async function inSlot(ctx: Reading, slot: OfPlan) {
  const rows = await ctx.trx
    .selectFrom('assets')
    .select([...slotColumns])
    .where('org_id', '=', ctx.orgId)
    .where('capture_script_id', '=', slot.capture_script_id)
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .forUpdate()
    .execute();
  const own = rows.filter((row) => slotOf(row) === slotOf(slot));
  return [
    ...own.filter(({ state }) => state === 'missing'),
    ...own.filter(({ state }) => state !== 'missing'),
  ];
}

/** Deletes those of these gaps that nothing uses. */
export async function dropGaps(ctx: WriteContext, ids: readonly string[]): Promise<void> {
  const uses = await usesOf(ctx, ids);
  const unused = ids.filter((id) => !uses.has(id));
  if (unused.length === 0) return;
  await ctx.trx.deleteFrom('assets').where('org_id', '=', ctx.orgId).where('id', 'in', unused).execute();
}

const mostFiles = 2000;

/** Refuses a plan that names a scene twice or of another product, a source that is no demo, or a size twice. */
async function checkScenes(
  ctx: WriteContext,
  productId: string,
  scenes: readonly SceneInput[],
  held: readonly Script[],
): Promise<void> {
  const known = new Set(held.map(({ id }) => id));
  const named = scenes.flatMap(({ id }) => (id === undefined ? [] : [id]));
  if (named.some((id) => !known.has(id))) throw refuse.notFound('scene of the capture plan');
  if (new Set(named).size < named.length) throw refuse.invalid('scenes', 'Name each scene once.');
  const sources = new Set<string>();
  let files = 0;
  for (const [at, scene] of scenes.entries()) {
    const slots = wantedOf('', scene.sizes, scene.languages).map(slotOf);
    if (new Set(slots).size < slots.length) {
      throw refuse.invalid(`scenes.${at}.sizes`, 'A size and a language stand in a scene once.');
    }
    if (scene.repository_path !== null && scene.demo_source_id !== null) {
      throw refuse.invalid(
        `scenes.${at}.repository_path`,
        'A script in the repository is run by the build of the product or by a person, with no demo source.',
      );
    }
    files += slots.length;
    if (scene.demo_source_id !== null) sources.add(scene.demo_source_id);
  }
  if (files > mostFiles) {
    throw refuse.invalid('scenes', `The plan asks for ${files} files, and ${mostFiles} is the most.`);
  }
  for (const id of sources) await findDemoSource(ctx, id, productId);
}

/**
 * The gaps are assets with the state `missing`. One that the plan asks for no more goes, and so does one whose
 * place an asset with a file has taken, if nothing uses it.
 */
async function syncMissing(ctx: WriteContext, productId: string, wanted: readonly Wanted[]): Promise<void> {
  const held = await ctx.trx
    .selectFrom('assets')
    .select([...slotColumns])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('capture_script_id', 'is not', null)
    .forUpdate()
    .execute();
  const asked = new Map(wanted.map((one) => [slotOf(one), one] as const));
  const filled = new Map(
    held.filter(({ state }) => state !== 'missing').map((asset) => [slotOf(asset), asset] as const),
  );
  const gaps = held.filter(({ state }) => state === 'missing');
  await dropGaps(
    ctx,
    gaps.filter((gap) => !asked.has(slotOf(gap)) || filled.has(slotOf(gap))).map(({ id }) => id),
  );
  const there = new Map([...gaps.map((gap) => [slotOf(gap), gap] as const), ...filled]);
  for (const [slot, { capture_script_id, kind, store, store_size, width_px, height_px, locale }] of asked) {
    const asset = there.get(slot);
    if (asset === undefined) {
      const id = ctx.ids.next();
      await ctx.trx
        .insertInto('assets')
        .values({
          id,
          org_id: ctx.orgId,
          product_id: productId,
          kind,
          store: store ?? null,
          store_size: store_size ?? null,
          locale,
          width_px,
          height_px,
          capture_script_id,
          state: 'missing',
          state_reason: 'The capture plan asks for it, and there is no file yet.',
        })
        .execute();
      await ctx.created({ table: 'assets', id, state: 'missing', product_id: productId });
    } else if (asset.state === 'missing' && (asset.width_px !== width_px || asset.height_px !== height_px)) {
      await ctx.trx
        .updateTable('assets')
        .set({ width_px, height_px })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', asset.id)
        .execute();
    }
  }
}

/** Whether a scene says something else than its row. Who saved it last stays with one that did not change. */
const differs = (row: Script, scene: number, set: Readonly<Record<string, unknown>>): boolean =>
  canonicalJson({ scene, ...set }) !==
  canonicalJson({
    scene: row.scene,
    name: row.name,
    steps: row.steps,
    sizes: row.sizes,
    languages: row.languages,
    duration_seconds: row.duration_seconds,
    repository_path: row.repository_path,
    demo_source_id: row.demo_source_id,
  });

/** Replaces the plan by these scenes. The caller holds the lock of the product. */
export async function savePlan(
  ctx: WriteContext,
  product: Product,
  scenes: readonly SceneInput[],
): Promise<void> {
  const held = await ctx.trx
    .selectFrom('capture_scripts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .forUpdate()
    .execute();
  await checkScenes(ctx, product.id, scenes, held);
  const before = canonicalJson(await showPlan(ctx, product.id));

  const wanted: Wanted[] = [];
  const kept = new Set<string>();
  for (const [at, scene] of scenes.entries()) {
    const {
      id: named,
      steps,
      sizes,
      name,
      languages,
      duration_seconds,
      repository_path,
      demo_source_id,
    } = scene;
    const id = named ?? ctx.ids.next();
    kept.add(id);
    wanted.push(...wantedOf(id, sizes, languages));
    const set = { name, steps, sizes, languages, duration_seconds, repository_path, demo_source_id };
    const row = held.find((one) => one.id === id);
    if (row !== undefined && !differs(row, at + 1, set)) continue;
    const values = {
      ...set,
      scene: at + 1,
      steps: json(steps),
      sizes: json(sizes),
      updated_by: ctx.who.membership_id,
      updated_by_via_login_id: ctx.who.login_id,
    };
    if (row === undefined) {
      await ctx.trx
        .insertInto('capture_scripts')
        .values({ id, org_id: ctx.orgId, product_id: product.id, ...values })
        .execute();
    } else {
      await ctx.trx
        .updateTable('capture_scripts')
        .set(values)
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', id)
        .execute();
    }
  }
  // The gaps of a scene go before it does. What was made of it stays, and belongs to no scene from then on.
  await syncMissing(ctx, product.id, wanted);
  const dropped = held.filter(({ id }) => !kept.has(id)).map(({ id }) => id);
  if (dropped.length > 0) {
    await ctx.trx
      .deleteFrom('capture_scripts')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', dropped)
      .execute();
  }
  if (canonicalJson(await showPlan(ctx, product.id)) === before) {
    ctx.unchanged();
    return;
  }
  ctx.record(about(product));
  ctx.audit({ details: { scenes: scenes.length, files: wanted.length, dropped: dropped.length } });
}
