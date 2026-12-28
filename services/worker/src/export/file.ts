/** The row in `files` of an export or a trace: filled when its bytes are stored, or marked as failed. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { lengthOf } from '../api.ts';
import type { JobContext } from '../context.ts';

/** Reads and writes the row: in its organization, or on the platform for a file that has none. */
export type InPlace = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) => Promise<Result>;
export const placeOf =
  (ctx: JobContext, orgId: string | null): InPlace =>
  (work) =>
    orgId === null ? ctx.asPlatform(work) : ctx.inOrg(orgId, work);

export async function storeFile(
  ctx: JobContext,
  inPlace: InPlace,
  file: { readonly id: string; readonly r2_key: string; readonly content_type: string },
  body: Uint8Array | AsyncIterable<Uint8Array>,
): Promise<void> {
  const stored = await ctx.ports.files.put({ key: file.r2_key, body, content_type: file.content_type });
  const taken = await inPlace(async (call) => {
    const { state } = (await call.trx
      .selectFrom('files')
      .select('state')
      .where('id', '=', file.id)
      .forUpdate()
      .executeTakeFirst()) ?? { state: null };
    if (state !== 'preparing') return false;
    const now = ctx.clock.now();
    await ctx.ports.machines.transition(call, {
      table: 'files',
      id: file.id,
      to: 'ready',
      set: {
        size_bytes: stored.size_bytes,
        ready_at: now,
        expires_at: new Date(now.getTime() + lengthOf('export_expiry')),
      },
    });
    return true;
  });
  // It was deleted while it was made.
  if (!taken) await ctx.ports.files.remove(file.r2_key);
}

/** After the last try. No partial file is kept (19 section 24). */
export async function failFile(ctx: JobContext, inPlace: InPlace, id: string, reason: string): Promise<void> {
  const key = await inPlace(async (call) => {
    const row = await call.trx
      .selectFrom('files')
      .select(['state', 'r2_key'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (row?.state !== 'preparing') return null;
    const expires_at = new Date(ctx.clock.now().getTime() + lengthOf('export_expiry'));
    await ctx.ports.machines.transition(call, {
      table: 'files',
      id,
      to: 'failed',
      set: { failed_reason: reason, expires_at },
    });
    return row.r2_key;
  });
  if (key !== null) await ctx.ports.files.remove(key);
}
