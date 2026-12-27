/**
 * The copy of a page that a run of the platform's research read. Chapter 16 section 12: "The pages read are kept as
 * evidence". The worker keeps it, and the reviewer opens it beside the address, which may say something else by then.
 */
import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { managed } from '../../files/store.ts';

const captureSeconds = 900;

/**
 * Where the text of a source stands that a run read for the shared knowledge. A source names its page and the day of
 * its reading, and with the run, or the item of a "still true", these are the whole key: no row has to hold it.
 */
export const knowledgeCaptureKey = (
  /**
   * Of a proposal its `origin_run_id`, or its own id where no run made it. Of an item that was found still true, the
   * id of the item.
   */
  readBy: string,
  { url, read_on }: { readonly url: string; readonly read_on: string },
): string => {
  const page = createHash('sha256').update(url.replace(/\/$/, '')).digest('hex').slice(0, 16);
  return `platform/knowledge/${readBy}/${page}-${read_on}.txt`;
};

interface Source {
  readonly url: string | Date | null;
  readonly read_on: string | Date;
  /** False: only seen in a list of results, so there is no page of it. */
  readonly opened: boolean;
}

/** An address of the copy of each source, by its place in the list. Null where none was kept. */
export async function capturesOf(
  ctx: ReadContext,
  readBy: readonly string[],
  sources: readonly Source[],
): Promise<(string | null)[]> {
  const files = managed(ctx.files);
  const found: (string | null)[] = [];
  for (const [index, { url, read_on, opened }] of sources.entries()) {
    let address: string | null = null;
    for (const reader of url === null || !opened ? [] : readBy) {
      const day = read_on instanceof Date ? read_on.toISOString().slice(0, 10) : read_on;
      const key = knowledgeCaptureKey(reader, { url: String(url), read_on: day });
      if ((await files.head(key)) === null) continue;
      const name = `source-${index + 1}.txt`;
      address = await files.downloadLink(key, { name, lasts_seconds: captureSeconds });
      break;
    }
    found.push(address);
  }
  return found;
}

/** Whoever may have read a source of an item: the check that found it still true, and the proposals that changed it. */
export async function readersOfItem(ctx: ReadContext, itemId: string): Promise<string[]> {
  const { rows } = await sql<{ reader: string }>`
    select coalesce(l.origin_run_id, l.id) as reader
    from learning_proposals l left join knowledge_versions v on v.id = l.knowledge_version_id
    where l.org_id is null and l.state = 'approved' and (l.knowledge_item_id = ${itemId}::uuid or v.item_id = ${itemId}::uuid)
    order by l.decided_at desc nulls last, l.id`.execute(ctx.trx);
  return [...new Set([itemId, ...rows.map(({ reader }) => reader)])];
}
