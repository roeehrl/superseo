/**
 * The files that the recording of a scene makes: one for each size and language, `preparing` until the session
 * has stored it. They prove what a capture shows and where it was recorded. Chapter 11 section 5.5, 27 section 17.
 */
import { refuse } from '@superseo/api-contract/ops';
import { type AssetKind, captureFileSchema } from '@superseo/api-contract/ops/main/asset';
import { orgFileKey } from '@superseo/api-contract/ports';
import { type CaptureScripts, json } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import type { Reads } from './listings.ts';
import type { Wanted } from './slots.ts';

type Script = Selectable<CaptureScripts>;
export type CaptureFile = z.output<typeof captureFileSchema>;

export const videos: readonly AssetKind[] = ['preview_video', 'demo_recording'];
export const storedFiles = z.array(captureFileSchema);

/** The file, when nothing shows it any more. A capture belongs to its asset. Answers whether it went. */
export async function dropCapture(ctx: WriteContext, id: string): Promise<boolean> {
  const { used_by } = await ctx.trx
    .selectFrom('files')
    .select(sql<string | null>`app.file_used_by(org_id, id)`.as('used_by'))
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  // The retention job removes the bytes.
  const step = { from: ['ready', 'failed'], to: 'deleted' };
  return used_by === null && (await follow(deskOf(ctx), 'files', id, step)) !== null;
}

/** What the recording before left: a file that never came has failed, and one that nobody registered goes. */
async function settle(ctx: WriteContext, script: Script): Promise<void> {
  const desk = deskOf(ctx);
  for (const { file_id } of storedFiles.parse(script.last_run_files)) {
    const never = await follow(desk, 'files', file_id, {
      from: ['preparing'],
      to: 'failed',
      set: { failed_reason: 'The recording ended without it, and the scene is recorded again.' },
    });
    if (never !== null) continue;
    const held = await ctx.trx
      .selectFrom('files')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', file_id)
      .where('state', '=', 'ready')
      .executeTakeFirst();
    if (held !== undefined) await dropCapture(ctx, file_id);
  }
}

/** The files of a new recording, in the order of the plan. */
export async function makeFiles(
  ctx: WriteContext,
  script: Script,
  wanted: readonly Wanted[],
  runId: string,
): Promise<CaptureFile[]> {
  await settle(ctx, script);
  const files: CaptureFile[] = [];
  for (const { kind, store = null, store_size = null, locale, width_px, height_px } of wanted) {
    const id = ctx.ids.next();
    const isVideo = videos.includes(kind);
    const words = [script.name, store_size ?? `${width_px} by ${height_px}`, locale].filter(Boolean);
    await ctx.trx
      .insertInto('files')
      .values({
        id,
        org_id: ctx.orgId,
        product_id: script.product_id,
        run_id: runId,
        kind: 'capture',
        name: `${words.join(', ')}.${isVideo ? 'mp4' : 'png'}`,
        r2_key: orgFileKey(ctx.orgId, 'capture', id),
        content_type: isVideo ? 'video/mp4' : 'image/png',
      })
      .execute();
    await ctx.created({ table: 'files', id, state: 'preparing', product_id: script.product_id });
    files.push({ file_id: id, kind, store, store_size, locale, width_px, height_px });
  }
  return files;
}

/** The scene whose last recording made this file, and what the file shows. Null: no recording made it. */
export async function recordedAs(ctx: Reads, fileId: string, productId: string) {
  const script = await ctx.trx
    .selectFrom('capture_scripts')
    .select(['id', 'last_run_id', 'last_run_source_id', 'last_run_files'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where(sql<boolean>`last_run_files @> ${json([{ file_id: fileId }])}::jsonb`)
    .executeTakeFirst();
  if (script === undefined) return null;
  const shows = storedFiles.parse(script.last_run_files).find(({ file_id }) => file_id === fileId);
  if (shows === undefined) throw new Error(`The recording of ${script.id} does not hold ${fileId}`);
  return { script_id: script.id, run_id: script.last_run_id, source_id: script.last_run_source_id, shows };
}

/** Refuses a scene that is not in the plan of the product. */
export async function mustBeScene(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const script = await ctx.trx
    .selectFrom('capture_scripts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .executeTakeFirst();
  if (script === undefined) throw refuse.notFound('scene of the capture plan');
}
