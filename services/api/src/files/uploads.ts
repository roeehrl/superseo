/** An upload: a row, an address that takes exactly the announced file, and the check that it arrived. */
import { refuse } from '@superseo/api-contract/ops';
import { type FileStore, type MachinePort, orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { WriteContext } from '../context.ts';
import { checkRoom } from '../domain/controls/limits.ts';
import { addressSeconds } from './kept.ts';
import { managed } from './store.ts';

const megabyte = 1024 * 1024;

/**
 * What may be uploaded, and how large. The design asks for a size limit and gives no number: these hold the
 * pictures and videos of a store listing and the documents that a product is learned from.
 */
export const uploadLimits = [
  { types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], max_bytes: 20 * megabyte },
  { types: ['video/mp4', 'video/webm', 'video/quicktime'], max_bytes: 500 * megabyte },
  {
    types: [
      'application/pdf',
      'application/json',
      'application/zip',
      'text/plain',
      'text/markdown',
      'text/csv',
    ],
    max_bytes: 25 * megabyte,
  },
] as const;

export function maxBytesFor(contentType: string): number {
  const limit = uploadLimits.find(({ types }) => (types as readonly string[]).includes(contentType));
  if (limit === undefined) {
    const allowed = uploadLimits.flatMap(({ types }) => [...types]).join(', ');
    throw refuse.invalid('content_type', `The types that can be uploaded are ${allowed}.`);
  }
  return limit.max_bytes;
}

/** How long after it was announced an upload that is not there is given up: it may still be on its way. */
const arrivesWithinMs = 3_600_000;

export interface Upload {
  readonly file_id: string;
  readonly upload_url: string;
  /** What the request that puts the bytes has to send. */
  readonly upload_headers: Readonly<Record<string, string>>;
  readonly max_bytes: number;
  readonly expires_at: Date;
}

/** For `file.upload_start`. */
export async function startUpload(
  ctx: WriteContext,
  file: {
    name: string;
    content_type: string;
    size_bytes: number;
    product_id?: string | null;
    /** An upload that was started and has not arrived. */
    file_id?: string | undefined;
  },
): Promise<Upload> {
  const max_bytes = maxBytesFor(file.content_type);
  if (file.size_bytes < 1 || file.size_bytes > max_bytes) {
    throw refuse.invalid('size_bytes', `A file of this type has from 1 to ${max_bytes} bytes.`);
  }
  const product_id = file.product_id ?? null;
  if (product_id !== null) {
    ctx.inScope(product_id);
    const product = await ctx.trx
      .selectFrom('products')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', product_id)
      .executeTakeFirst();
    if (product === undefined) throw refuse.notFound('product');
  }
  if (file.file_id !== undefined) return addressAgain(ctx, file.file_id, { ...file, product_id }, max_bytes);
  await checkRoom(ctx, 'files_kept', file.size_bytes);
  const id = ctx.ids.next();
  const key = orgFileKey(ctx.orgId, 'upload', id);
  await ctx.trx
    .insertInto('files')
    .values({
      id,
      org_id: ctx.orgId,
      product_id,
      kind: 'upload',
      name: file.name,
      r2_key: key,
      content_type: file.content_type,
      // The announced size, which the address holds the bytes to.
      size_bytes: file.size_bytes,
      made_by: ctx.who.membership_id,
      made_via_login_id: ctx.who.login_id,
      run_id: ctx.who.run_id,
    })
    .execute();
  await ctx.created({ table: 'files', id, state: 'preparing', product_id });
  ctx.record({ kind: 'file', id, name: file.name, product_id });
  return addressed(ctx, { id, key, content_type: file.content_type, size_bytes: file.size_bytes }, max_bytes);
}

async function addressed(
  ctx: WriteContext,
  file: {
    readonly id: string;
    readonly key: string;
    readonly content_type: string;
    readonly size_bytes: number;
  },
  max_bytes: number,
): Promise<Upload> {
  const { content_type, size_bytes } = file;
  return {
    file_id: file.id,
    upload_url: await ctx.files.uploadLink(file.key, {
      content_type,
      size_bytes,
      lasts_seconds: addressSeconds,
    }),
    upload_headers: { 'content-type': content_type },
    max_bytes,
    expires_at: new Date(ctx.now.getTime() + addressSeconds * 1000),
  };
}

/** Another address for a file that was announced and is not there, for whoever announced it and for the same bytes. */
async function addressAgain(
  ctx: WriteContext,
  id: string,
  given: { name: string; content_type: string; size_bytes: number; product_id: string | null },
  max_bytes: number,
): Promise<Upload> {
  const row = await ctx.trx
    .selectFrom('files')
    .select(['name', 'state', 'r2_key', 'content_type', 'size_bytes', 'product_id', 'created_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('kind', '=', 'upload')
    .where('made_by', 'is not distinct from', ctx.who.membership_id)
    .where('made_via_login_id', 'is not distinct from', ctx.who.login_id)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('file');
  const { name, content_type, size_bytes, product_id } = given;
  const isSame =
    row.name === name &&
    row.content_type === content_type &&
    Number(row.size_bytes) === size_bytes &&
    row.product_id === product_id;
  if (!isSame) throw refuse.invalid('file_id', 'It was announced as another file. Leave file_id out.');
  const lastAddress = row.created_at.getTime() + arrivesWithinMs - addressSeconds * 1000;
  if (row.state !== 'preparing' || ctx.now.getTime() > lastAddress) {
    const state = row.state === 'preparing' ? 'given up' : row.state;
    throw refuse.state(state, 'Start a new upload, without file_id.', 'file.upload_start');
  }
  ctx.record({ kind: 'file', id, name, product_id });
  ctx.unchanged();
  return addressed(ctx, { id, key: row.r2_key, content_type, size_bytes }, max_bytes);
}

/**
 * Looks whether the bytes of an upload arrived, and moves its row. The machine lets a job do that, so the
 * call is a job's. `waiting`: nothing is there yet and it may still come.
 */
export async function settleUpload(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  files: FileStore,
  id: string,
): Promise<'ready' | 'failed' | 'waiting'> {
  const row = await call.trx
    .selectFrom('files')
    .select(['state', 'r2_key', 'size_bytes', 'content_type', 'created_at'])
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .where('kind', '=', 'upload')
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('file');
  if (row.state !== 'preparing') return row.state === 'ready' ? 'ready' : 'failed';
  const found = await managed(files).head(row.r2_key);
  if (found === null) {
    if (call.clock.now().getTime() < row.created_at.getTime() + arrivesWithinMs) return 'waiting';
    await machines.transition(call, {
      table: 'files',
      id,
      to: 'failed',
      set: { failed_reason: 'The file did not arrive' },
    });
    return 'failed';
  }
  if (found.size_bytes !== Number(row.size_bytes) || found.content_type !== row.content_type) {
    await files.remove(row.r2_key);
    await machines.transition(call, {
      table: 'files',
      id,
      to: 'failed',
      set: { failed_reason: 'The file is not the one that was announced' },
    });
    return 'failed';
  }
  await machines.transition(call, { table: 'files', id, to: 'ready', set: { size_bytes: found.size_bytes } });
  return 'ready';
}

/** For `file.delete`: an export or an upload. The retention job removes the bytes. */
export async function deleteFile(ctx: WriteContext, id: string): Promise<void> {
  const row = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'name', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('state', '<>', 'deleted')
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('file');
  if (row.kind === 'capture') {
    throw refuse.invalid('file_id', 'A capture belongs to its asset. An export or an upload can be deleted.');
  }
  ctx.inScope(row.product_id);
  await ctx.transition({ table: 'files', id, to: 'deleted' });
  ctx.record({ kind: 'file', id, name: row.name, product_id: row.product_id });
}
