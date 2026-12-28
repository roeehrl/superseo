/**
 * The capture behind a fact: chapter 14 section 3.1, chapter 27 on `lead_facts`. What a run opened stands in its own
 * trace, so the page is kept from there as it was read, once for each page of a run. A caller that has no run may name
 * a picture of the page that is a file of the organization already.
 */
import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import { orgFileKey } from '@superseo/api-contract/ports';
import { type RawBuilder, sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';

/** The operations whose answer is a page. The extract of a search result is none. */
const reads = ['browser.fetch', 'browser.read'];
const longest = 1_000_000;

/** One page has one address, with or without the slash at its end and whatever part of it was meant. */
function addressOf(address: string): string {
  const url = URL.parse(address);
  if (url === null) return address;
  url.hash = '';
  return url.href.replace(/\/$/, '');
}

/** A picture that the caller names: ready, of this product or of none, and of a kind that shows a page. */
export async function checkCapture(ctx: WriteContext, fileId: string, productId: string): Promise<string> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', fileId)
    .executeTakeFirst();
  if (file === undefined || (file.product_id !== null && file.product_id !== productId))
    throw refuse.notFound('file');
  if (file.kind !== 'capture' && file.kind !== 'upload')
    throw refuse.invalid('capture_file_id', 'Give a picture of the page: a capture, or an uploaded file.');
  if (file.state !== 'ready') throw refuse.state(file.state, 'Give a picture that is there.', 'file.get');
  return fileId;
}

export interface Reading {
  readonly run_id: string | null;
  readonly product_id: string;
}

/**
 * Gives the capture of a page that the run opened, by its address, and makes it the first time a fact asks for it.
 * Null: the run opened no such page, or no run read it.
 */
export function capturesOf(ctx: WriteContext, { run_id, product_id }: Reading) {
  let pages: Map<string, { read_at: string; text: string }> | null = null;
  const made = new Map<string, string>();

  const readPages = async (runId: string) => {
    const { rows } = await sql<{ source: string; read_at: string; text: string }>`
      select o ->> 'source' as source, o ->> 'read_at' as read_at, o ->> 'text' as text
      from run_content c join run_steps s on s.org_id = c.org_id and s.run_id = c.run_id and s.id = c.step_id
        cross join lateral jsonb_array_elements(case jsonb_typeof(c.content #> '{answer,outside}')
          when 'array' then c.content #> '{answer,outside}' else '[]' end) as o
      where c.org_id = ${ctx.orgId} and c.run_id = ${runId} and c.kind = 'tool_output' and not c.is_shadow
        and s.operation = any(${reads}::text[]) and o ->> 'text' <> ''
      order by s.seq, c.seq`.execute(ctx.trx);
    // Of a page that was opened twice the later reading is the one that the facts come from.
    return new Map(rows.map(({ source, ...page }) => [addressOf(source), page]));
  };

  return async (source: string): Promise<string | null> => {
    if (run_id === null) return null;
    const address = addressOf(source);
    const known = made.get(address);
    if (known !== undefined) return known;
    pages ??= await readPages(run_id);
    const page = pages.get(address);
    if (page === undefined) return null;
    const words = `${address}\nRead ${page.read_at}\n\n${page.text.slice(0, longest)}\n`;
    // The key is that of the content, so the same page of the same run is one file, however often it is asked for.
    const hash = createHash('sha256').update(`${run_id}\n${words}`).digest('hex');
    const key = orgFileKey(ctx.orgId, 'capture', `${hash}.txt`);
    const content_type = 'text/plain; charset=utf-8';
    const held = await ctx.trx
      .selectFrom('files')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('r2_key', '=', key)
      .where('state', '=', 'ready')
      .executeTakeFirst();
    let id = held?.id;
    if (id === undefined) {
      const { size_bytes } = await ctx.files.put({ key, body: Buffer.from(words, 'utf8'), content_type });
      id = ctx.ids.next();
      const stored = await ctx.trx
        .insertInto('files')
        .values({
          id,
          org_id: ctx.orgId,
          product_id,
          run_id,
          kind: 'capture',
          state: 'ready',
          name: `${new URL(address).hostname}.txt`,
          r2_key: key,
          content_type,
          size_bytes,
          ready_at: ctx.now,
        })
        // The capture of a lead that was deleted since. Its bytes go, so it is no proof any more.
        .onConflict((conflict) => conflict.column('r2_key').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (stored === undefined) return null;
    }
    made.set(address, id);
    return id;
  };
}

/** A picture that an asset, a placement or anything else shows too stays. The function names a fact last. */
export const onlyFactsUse = (file: RawBuilder<unknown>) =>
  sql<boolean>`app.file_used_by(f.org_id, ${file}) = 'lead_fact'`;

/** The capture of a fact that is removed goes with it, unless another fact that is kept stands on the same page. */
export async function dropCapture(ctx: WriteContext, factId: string): Promise<boolean> {
  const { rows } = await sql<{ id: string }>`
    select f.capture_file_id as id from lead_facts f
    where f.org_id = ${ctx.orgId} and f.id = ${factId} and f.capture_file_id is not null
      and not exists (select from lead_facts o where o.org_id = f.org_id and o.id <> f.id and o.removed_at is null
        and o.capture_file_id = f.capture_file_id)
      and ${onlyFactsUse(sql`f.capture_file_id`)}`.execute(ctx.trx);
  const [file] = rows;
  if (file === undefined) return false;
  // The row is marked, and `retention.purge` removes the bytes.
  return (await follow(deskOf(ctx), 'files', file.id, { from: ['ready', 'failed'], to: 'deleted' })) !== null;
}
