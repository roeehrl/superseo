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
  /** What the picture shows, for the name of the file. */
  readonly name: string;
  /** The same for each try of the same reading. */
  readonly key: string;
}
export type Picture = { readonly file_id: string } | { readonly ended: SessionEnd } | Later;

async function bytesOf(ctx: JobContext, key: string): Promise<{ body: Buffer; content_type: string }> {
  const file = await ctx.ports.files.get(key);
  if (file === null) throw new Error('A picture that was just taken is gone');
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return { body: Buffer.concat(parts), content_type: file.content_type };
}

export async function takePicture(ctx: JobContext, asked: PictureToTake): Promise<Picture> {
  const { org_id, product_id, account_id, run_id, address, name, key } = asked;
  const r2_key = orgFileKey(org_id, 'capture', key);
  const before = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('files')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('r2_key', '=', r2_key)
      .executeTakeFirst(),
  );
  if (before?.state === 'ready') return { file_id: before.id };
  const taken = await withSession(
    ctx,
    { org_id, product_id, account_id, goal: `Take the picture of ${name}`, key: `picture:${key}` },
    async (session) => {
      const page = await session.read({ kind: 'open', address });
      if (page.wall !== null) return { wall: page.wall, session_id: session.id };
      return { at: await session.capture('screen') };
    },
  );
  if (isLater(taken)) return taken;
  if ('ended' in taken) return taken;
  if ('wall' in taken.done) {
    const { wall, session_id } = taken.done;
    const detail = `The page asks for ${wall.replaceAll('_', ' ')} before it shows its numbers.`;
    return { ended: { reason: 'not_allowed', detail, session_id } };
  }
  const { body, content_type } = await bytesOf(ctx, taken.done.at);
  const file_id = await ctx.inOrg(org_id, async (call) => {
    if (before !== undefined) return before.id;
    const id = ctx.ids.next();
    await call.trx
      .insertInto('files')
      .values({ id, org_id, product_id, run_id, kind: 'capture', name, r2_key, content_type })
      .execute();
    await ctx.ports.machines.created(call, { table: 'files', id, state: 'preparing', product_id });
    return id;
  });
  const { size_bytes } = await ctx.ports.files.put({ key: r2_key, body, content_type });
  await ctx.inOrg(org_id, (call) =>
    ctx.ports.machines.transition(call, {
      table: 'files',
      id: file_id,
      from: ['preparing'],
      to: 'ready',
      set: { size_bytes },
    }),
  );
  await ctx.ports.files.remove(taken.done.at);
  return { file_id };
}
