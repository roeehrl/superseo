/** The pages of a research run: read as a stranger sees them, and kept where the evidence of a check is shown. */
import { createHash } from 'node:crypto';
import { cleanOutside } from '@superseo/guardrails/outside';
import type { JobContext } from '../context.ts';
import { isLater, type ReadPage, readPage, type UnreadPage } from '../reading/index.ts';

/** A run waits so long for its turn at a site. A longer pause is a page that was not read. */
const waitsMostMs = 60_000;
const turnsMost = 3;

export async function openPage(ctx: JobContext, url: string): Promise<ReadPage | UnreadPage> {
  let because = 'The site has to be read more slowly';
  for (let turn = 0; turn < turnsMost; turn += 1) {
    // The frame remembers the robots.txt of a site for one context, a refused reading of it too.
    const read = await readPage(turn === 0 ? ctx : { ...ctx }, { org_id: null, url });
    if (!isLater(read)) return read;
    because = read.because;
    const ms = read.later.getTime() - ctx.clock.now().getTime();
    if (ms > waitsMostMs) break;
    await ctx.clock.wait(Math.max(ms, 1), ctx.signal);
  }
  return { ok: false, reason: 'timeout', detail: because, status: null };
}

const shortHash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

export interface KeptPage {
  readonly url: string;
  readonly read_at: string;
  readonly capture_key: string;
}

/** What the page said, as text alone. The same page with the same words is one file, however often it is kept. */
export async function keepPages(
  { ports }: JobContext,
  folder: string,
  pages: Iterable<ReadPage>,
): Promise<KeptPage[]> {
  const kept: KeptPage[] = [];
  for (const { url, title, text, content_hash } of pages) {
    const capture_key = `${folder}/${shortHash(url)}-${content_hash.slice(0, 32)}.txt`;
    const words = cleanOutside(text.text, Number.POSITIVE_INFINITY).text;
    const head = [title ?? '', url, `Read on ${text.read_at.toISOString()}`].filter((line) => line !== '');
    await ports.files.put({
      key: capture_key,
      body: Buffer.from([...head, '', words].join('\n')),
      content_type: 'text/plain; charset=utf-8',
    });
    kept.push({ url, read_at: text.read_at.toISOString(), capture_key });
  }
  return kept;
}
