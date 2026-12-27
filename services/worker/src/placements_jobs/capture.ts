/** What was read at the address, as a file of the organization. Chapter 13 section 5.9: "a capture of the page". */
import { orgFileKey } from '@superseo/api-contract/ports';
import type { JobContext } from '../context.ts';
import type { Capture } from './look.ts';

async function bytesOf(ctx: JobContext, key: string): Promise<Buffer | null> {
  const file = await ctx.ports.files.get(key);
  if (file === null) return null;
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return Buffer.concat(parts);
}

/** The picture of the browser where there is one, and else the words. Answers the id of the file. */
export async function keepCapture(
  ctx: JobContext,
  given: {
    readonly org_id: string;
    readonly row: { readonly id: string; readonly product_id: string | null; readonly venue_name: string };
    readonly capture: Capture;
    /** The same for each try of the same look. */
    readonly key: string;
  },
): Promise<string | null> {
  const { org_id, row, capture, key } = given;
  const picture = capture.screenshot_key === null ? null : await bytesOf(ctx, capture.screenshot_key);
  if (picture === null && capture.text.trim() === '') return null;
  // The words are text from outside, so they are kept as words, whatever the page was.
  const content_type = picture === null ? 'text/plain; charset=utf-8' : 'image/png';
  const body = picture ?? Buffer.from(capture.text, 'utf8');
  const r2_key = orgFileKey(org_id, 'capture', key.replaceAll(':', '-'));
  const file = await ctx.inOrg(org_id, async (call) => {
    const before = await call.trx
      .selectFrom('files')
      .select(['id', 'state'])
      .where('org_id', '=', org_id)
      .where('r2_key', '=', r2_key)
      .executeTakeFirst();
    if (before !== undefined) return before;
    const id = ctx.ids.next();
    await call.trx
      .insertInto('files')
      .values({
        id,
        org_id,
        product_id: row.product_id,
        kind: 'capture',
        name: `The post on ${row.venue_name}`,
        r2_key,
        content_type,
      })
      .execute();
    await ctx.ports.machines.created(call, {
      table: 'files',
      id,
      state: 'preparing',
      product_id: row.product_id,
    });
    return { id, state: 'preparing' };
  });
  if (file.state !== 'preparing') return file.state === 'ready' ? file.id : null;
  const { size_bytes } = await ctx.ports.files.put({ key: r2_key, body, content_type });
  await ctx.inOrg(org_id, (call) =>
    ctx.ports.machines.transition(call, {
      table: 'files',
      id: file.id,
      from: ['preparing'],
      to: 'ready',
      set: { size_bytes },
    }),
  );
  if (picture !== null && capture.screenshot_key !== null) {
    await ctx.ports.files.remove(capture.screenshot_key);
  }
  return file.id;
}
