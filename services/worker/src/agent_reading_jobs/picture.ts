/**
 * The screenshot behind a number of a screen: "each snapshot with a screenshot as evidence" (11 section 8). The
 * Operator reads, and its session keeps no picture. So the page that it named is opened once more with the same
 * sign-in, and its picture is a file of the organization.
 */
import { orgFileKey } from '@superseo/api-contract/ports';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { isLater, type SessionEnd, withSession } from '../reading/index.ts';

export interface PictureToTake {
  readonly org_id: string;
  readonly product_id: string;
  readonly account_id: string;
  readonly run_id: string;
  readonly address: string;
  /** What the picture shows, for the name of the file. Its ending follows from what the browser gives. */
  readonly name: string;
  /** The same for each try of the same reading, and so without an ending. */
  readonly key: string;
}
export type Picture =
  | { readonly file_id: string }
  /** `isOver`: nothing more is seen with this account before somebody acts. */
  | { readonly failed: string; readonly isOver: boolean }
  | Later;

const stopsAll: ReadonlySet<SessionEnd['reason']> = new Set(['nobody_came', 'signed_out', 'no_place']);

async function bytesOf(ctx: JobContext, key: string): Promise<{ body: Buffer; content_type: string }> {
  const file = await ctx.ports.files.get(key);
  if (file === null) throw new Error('A picture that was just taken is gone');
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return { body: Buffer.concat(parts), content_type: file.content_type };
}

/**
 * A job that comes back begins from its start, so the row of the file says what became of the picture: a second look
 * at the same reading opens no second session, also where the first one brought nothing.
 */
export async function takePicture(ctx: JobContext, asked: PictureToTake): Promise<Picture> {
  const { org_id, product_id, account_id, run_id, address, name, key } = asked;
  const r2_key = orgFileKey(org_id, 'capture', key);
  const file = await ctx.inOrg(org_id, async (call) => {
    const before = await call.trx
      .selectFrom('files')
      .select(['id', 'state', 'failed_reason'])
      .where('org_id', '=', org_id)
      .where('r2_key', '=', r2_key)
      .executeTakeFirst();
    if (before !== undefined) return before;
    const id = ctx.ids.next();
    await call.trx
      .insertInto('files')
      .values({ id, org_id, product_id, run_id, kind: 'capture', name, r2_key, content_type: 'image/jpeg' })
      .execute();
    await ctx.ports.machines.created(call, { table: 'files', id, state: 'preparing', product_id });
    return { id, state: 'preparing', failed_reason: null };
  });
  if (file.state === 'ready') return { file_id: file.id };
  if (file.state !== 'preparing') return { failed: file.failed_reason ?? 'It was deleted.', isOver: false };
  const end = (
    to: 'ready' | 'failed',
    set: { size_bytes: number; content_type: string; name: string } | { failed_reason: string },
  ) =>
    ctx.inOrg(org_id, (call) =>
      ctx.ports.machines.transition(call, { table: 'files', id: file.id, from: ['preparing'], to, set }),
    );
  const taken = await withSession(
    ctx,
    { org_id, product_id, account_id, goal: `Take the picture of ${name}`, key: `picture:${key}` },
    async (session): Promise<{ at: string } | { wall: string }> => {
      const page = await session.read({ kind: 'open', address });
      return page.wall === null ? { at: await session.capture('screen') } : { wall: page.wall };
    },
  );
  if (isLater(taken)) return taken;
  if ('ended' in taken || 'wall' in taken.done) {
    const failed =
      'ended' in taken
        ? taken.ended.detail
        : `The page asks for ${('wall' in taken.done ? taken.done.wall : '').replaceAll('_', ' ')} before it shows its numbers.`;
    await end('failed', { failed_reason: failed });
    return { failed, isOver: 'ended' in taken && stopsAll.has(taken.ended.reason) };
  }
  // The browser says what kind of picture it gives, and the file says the same wherever it is opened.
  const { body, content_type } = await bytesOf(ctx, taken.done.at);
  const { size_bytes } = await ctx.ports.files.put({ key: r2_key, body, content_type });
  const ending = content_type === 'image/jpeg' ? 'jpg' : content_type.split('/')[1];
  await end('ready', { size_bytes, content_type, name: `${name}.${ending}` });
  await ctx.ports.files.remove(taken.done.at);
  return { file_id: file.id };
}
