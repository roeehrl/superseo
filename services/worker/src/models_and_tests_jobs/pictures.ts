/**
 * The pictures of the suite of `guard.asset`. A case names each by the id of a row of `files`, as an asset does, and
 * the pictures themselves come with the release beside the cases (`knowledge/evaluations`). So before the suite runs
 * they are put into the store, each with its row, which belongs to the platform.
 */
import { readFile } from 'node:fs/promises';
import type { EvaluationCase } from '@superseo/llm';
import { z } from 'zod';
import type { JobContext } from '../context.ts';

const folder = new URL('../../../../knowledge/evaluations/guard.asset/', import.meta.url);
const contentType = 'image/png';
const picturesSchema = z.looseObject({
  /** The files beside the case, in the order of `images`. */
  pictures: z.array(z.string().regex(/^[\w-]+\.png$/)).default([]),
  images: z.array(z.uuid()).default([]),
});

async function put(ctx: JobContext, id: string, name: string): Promise<void> {
  const key = `platform/evaluations/pictures/${name}`;
  const row = await ctx.asPlatform(async (call) => {
    const found = await call.trx
      .selectFrom('files')
      .select(['state', 'r2_key'])
      .where('id', '=', id)
      .where('org_id', 'is', null)
      .executeTakeFirst();
    if (found !== undefined) return found;
    await call.trx
      .insertInto('files')
      .values({ id, org_id: null, kind: 'capture', name, r2_key: key, content_type: contentType })
      .execute();
    await ctx.ports.machines.created(call, { table: 'files', id, state: 'preparing' });
    return { state: 'preparing', r2_key: key };
  });
  // Also where the row is there: a later release may have another picture under the name.
  const body = await readFile(new URL(name, folder));
  const { size_bytes } = await ctx.ports.files.put({ key: row.r2_key, body, content_type: contentType });
  if (row.state !== 'preparing') return;
  await ctx.asPlatform((call) =>
    ctx.ports.machines.transition(call, {
      table: 'files',
      id,
      from: ['preparing'],
      to: 'ready',
      set: { size_bytes },
    }),
  );
}

/** Puts the pictures of a case where a model is given them from, each once in a run. */
export function createPictures(ctx: JobContext): (one: EvaluationCase) => Promise<void> {
  const done = new Map<string, Promise<void>>();
  return async (one) => {
    const { pictures, images } = picturesSchema.parse(one.input);
    // A case that a person of the platform wrote may name files that are there already.
    if (pictures.length === 0) return;
    if (pictures.length !== images.length)
      throw new Error(
        `The case ${one.key} has ${pictures.length} pictures and ${images.length} ids for them`,
      );
    await Promise.all(
      images.map((id, at) => {
        const putting = done.get(id) ?? put(ctx, id, pictures[at] ?? '');
        done.set(id, putting);
        return putting;
      }),
    );
  };
}
