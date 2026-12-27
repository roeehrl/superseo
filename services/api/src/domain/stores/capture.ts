/** A product's capture plan: its rows of `capture_scripts`, one scene each. Chapter 11 section 5.5. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import {
  type AssetKind,
  type capturePlanSchema,
  captureSizeSchema,
  captureStepSchema,
} from '@superseo/api-contract/ops/main/asset';
import type { CaptureScripts, ProductSources } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { withoutModels } from '../runs/models.ts';
import { nameOf } from '../sources/index.ts';

type ShownPlan = Wire<z.output<typeof capturePlanSchema>>;
type Scene = ShownPlan['scenes'][number];

export const storedSteps = z.array(captureStepSchema);
export const storedSizes = z.array(captureSizeSchema);

/** The sources of a product that are marked as demo data. Nothing else is ever recorded. */
export async function demoSources(ctx: ReadContext, productId: string) {
  const rows = await ctx.trx
    .selectFrom('product_sources')
    .select(['id', 'kind', 'url', 'repository', 'store'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('is_demo', '=', true)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  return rows.map((row) => ({ id: row.id, name: nameOf(row) }));
}

const notDemo = {
  state: 'not demo data',
  text: 'Images and videos show demo data only. Mark the source as demo data first.',
  operation: 'source.update',
} as const;

/** The source that a capture ran against, or is to run against. One that is not marked is refused. */
export async function findDemoSource(
  ctx: ReadContext,
  id: string,
  productId: string,
): Promise<Selectable<ProductSources>> {
  const source = await ctx.trx
    .selectFrom('product_sources')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  if (source === undefined) throw refuse.notFound('source');
  if (!source.is_demo) throw refuse.state(notDemo.state, notDemo.text, notDemo.operation);
  return source;
}

type OfScene = Pick<Selectable<CaptureScripts>, 'repository_path' | 'demo_source_id' | 'steps' | 'sizes'>;
/** What the plan and the recording read of a source. Null: the scene has none, or it was removed. */
type OfSource = Pick<ProductSources, 'kind' | 'url'> & { readonly is_demo: boolean };

/** Why a scene cannot be recorded, in the words of a refusal. The plan shows the same (11 section 5.5). */
export function whyNotRecorded(scene: OfScene, source: OfSource | null) {
  if (scene.repository_path !== null) {
    return {
      state: 'in the repository',
      text: `Its script is ${scene.repository_path}. The build of the product or a person runs it, and the files are uploaded.`,
      operation: 'asset.save',
    } as const;
  }
  if (scene.demo_source_id === null || source === null) {
    return {
      state: 'no demo source',
      text: 'Say in the plan which demo source it runs against.',
      operation: 'asset.capture_plan_save',
    } as const;
  }
  if (!source.is_demo) return notDemo;
  if (source.kind !== 'site' || source.url === null) {
    return {
      state: 'not a site',
      text: 'Only a demo that runs in a browser can be recorded here. Upload the files of any other.',
      operation: 'asset.save',
    } as const;
  }
  for (const [part, held] of [
    ['steps', scene.steps],
    ['sizes', scene.sizes],
  ] as const) {
    if (Array.isArray(held) && held.length === 0) {
      return {
        state: `no ${part}`,
        text: `The scene has no ${part} yet.`,
        operation: 'asset.capture_plan_save',
      } as const;
    }
  }
  return null;
}

const readScenes = (ctx: ReadContext, productId: string) =>
  ctx.trx
    .selectFrom('capture_scripts as script')
    .leftJoin('product_sources as source', (join) =>
      join
        .onRef('source.org_id', '=', 'script.org_id')
        .onRef('source.id', '=', 'script.demo_source_id')
        .on('source.removed_at', 'is', null),
    )
    .leftJoin('runs as run', (join) =>
      join.onRef('run.org_id', '=', 'script.org_id').onRef('run.id', '=', 'script.last_run_id'),
    )
    .selectAll('script')
    .select(['run.state as run_state', 'run.state_reason'])
    .select(['source.kind', 'source.url', 'source.repository', 'source.store', 'source.is_demo'])
    .where('script.org_id', '=', ctx.orgId)
    .where('script.product_id', '=', productId)
    .orderBy('script.scene')
    .execute();

type SceneRow = Awaited<ReturnType<typeof readScenes>>[number];
type RunState = NonNullable<NonNullable<Scene['last_run']>['state']>;

const endings: Readonly<Record<string, string>> = {
  failed: 'The recording failed',
  stopped: 'The recording was stopped',
  stopped_budget: 'The recording stopped, because its budget was spent',
};

/** The last recording of a scene, as its run says it. One that is under way or done has no error. */
function showRun(row: SceneRow, clean: (text: string) => string): Scene['last_run'] {
  if (row.last_run_at === null) return null;
  const ending = endings[row.run_state ?? ''];
  const reason = row.state_reason ? `: ${clean(row.state_reason)}` : '.';
  return {
    run_id: row.last_run_id,
    at: row.last_run_at,
    state: row.run_state as RunState | null,
    error: ending === undefined ? row.last_run_error : `${ending}${reason}`,
  };
}

/** What was made of each scene. A gap was not. */
async function readUses(
  ctx: ReadContext,
  productId: string,
): Promise<Map<string, Scene['used_in'][number][]>> {
  const rows = await ctx.trx
    .selectFrom('assets')
    .select(({ fn }) => ['capture_script_id', 'store', 'kind', fn.countAll<string>().as('assets')])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('capture_script_id', 'is not', null)
    .where('state', '!=', 'missing')
    .groupBy(['capture_script_id', 'store', 'kind'])
    .orderBy('store')
    .orderBy('kind')
    .execute();
  const uses = new Map<string, Scene['used_in'][number][]>();
  for (const { capture_script_id, store, kind, assets } of rows) {
    const id = capture_script_id ?? '';
    uses.set(id, [...(uses.get(id) ?? []), { store, kind: kind as AssetKind, assets: Number(assets) }]);
  }
  return uses;
}

export async function showPlan(ctx: ReadContext, productId: string): Promise<ShownPlan> {
  const rows = await readScenes(ctx, productId);
  const uses = await readUses(ctx, productId);
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.updated_by, via: row.updated_by_via_login_id })),
  );
  const clean = await withoutModels(
    ctx,
    rows.flatMap(({ last_run_id }) => (last_run_id === null ? [] : [last_run_id])),
  );
  const seconds = rows.map(({ duration_seconds }) => duration_seconds);
  const known = seconds.filter((one) => one !== null);
  return {
    product_id: productId,
    scenes: rows.map((row): Scene => {
      const { demo_source_id: sourceId, kind, is_demo } = row;
      const steps = storedSteps.parse(row.steps);
      const sizes = storedSizes.parse(row.sizes);
      const why = whyNotRecorded(
        row,
        kind === null ? null : { kind, url: row.url, is_demo: is_demo === true },
      );
      return {
        id: row.id,
        scene: row.scene,
        name: row.name,
        steps,
        sizes,
        languages: row.languages,
        duration_seconds: row.duration_seconds,
        repository_path: row.repository_path,
        demo_source:
          sourceId === null || kind === null
            ? null
            : { id: sourceId, name: nameOf({ ...row, kind }), is_demo: is_demo === true },
        can_record: why === null,
        cannot_record: why?.text ?? null,
        last_run: showRun(row, clean),
        used_in: uses.get(row.id) ?? [],
        updated: {
          by: named({ by: row.updated_by, via: row.updated_by_via_login_id }),
          at: row.updated_at,
        },
      };
    }),
    duration_seconds:
      known.length === 0 || known.length < seconds.length ? null : known.reduce((sum, one) => sum + one, 0),
    demo_sources: await demoSources(ctx, productId),
  };
}
