/**
 * A reading of many pages that is longer than one run. The Chrome UX Report and PageSpeed Insights give all
 * organizations together so many answers a minute, so a run is often asked to wait before it has them all. What it has
 * is kept in a file with the keys of the raw answers, and the run goes on after it when it comes back. Chapter 09
 * section 4, chapter 15 section 4.1.
 *
 *   const reading = await takeUp(run, 'crux', answerSchema);
 *   for (...) if (not in reading.items) reading.items.push(await reading.ask(...));
 *   return reading.end(() => ...);
 *
 * The raw answers are handed to the run when the reading ends, well or badly, so that its row names them.
 */
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { orgFileKey } from '@superseo/api-contract/ports';
import { isConnectorError, type RawFile, removeRaw } from '@superseo/connectors';
import { z } from 'zod';
import { type CollectorRun, UnreadableError } from '../collecting/index.ts';
import type { Later } from '../define.ts';
import { readJson, writeJson } from './store.ts';

/** A run waits for a provider for a day at most. What is older belongs to a run that never came back. */
const standsForMs = 25 * 3_600_000;
/** A worker that is lost takes no more than so many answers with it. */
const keepsEvery = 40;

export interface Reading<Item> {
  /** What was read, by this run and by those that it goes on after. */
  readonly items: Item[];
  /** One read of the provider, which has no connection. The answer is held against `shape`. */
  ask<Answer>(method: string, args: unknown, shape: z.ZodType<Answer>): Promise<Answer>;
  /**
   * Does the work and ends the reading with it. Where the work answers a `Later`, or the provider asks to wait, what
   * was read is kept for the next run.
   */
  end<Answer>(work: () => Promise<Answer | Later>): Promise<Answer | Later>;
}

const isLater = (value: unknown): value is Later =>
  typeof value === 'object' && value !== null && 'later' in value && 'because' in value;

const mayGoOn = (error: unknown): boolean =>
  isConnectorError(error) && (error.retry_at !== null || error.kind === 'cancelled');

export async function takeUp<Item>(
  run: CollectorRun,
  provider: ProviderKey,
  item: z.ZodType<Item>,
): Promise<Reading<Item>> {
  const { ctx, org_id, source } = run;
  const { files } = ctx.ports;
  const place = orgFileKey(org_id, 'raw', `${provider}/${source.id}/reading.json`);
  const shape = z.object({
    target: z.string(),
    kept_at: z.string(),
    items: z.array(item),
    raw: z.array(z.object({ key: z.string(), bytes: z.number() })),
  });

  const raw: RawFile[] = [];
  const items: Item[] = [];
  const before = await readJson(files, place, shape);
  if (before !== null) {
    const isFresh = ctx.clock.now().getTime() - Date.parse(before.kept_at) < standsForMs;
    const [first] = before.raw;
    // A run that joined the raw files and was cut right then has taken them already, the first of them first.
    const isWhole = first === undefined || (await files.get(first.key)) !== null;
    if (isFresh && isWhole && before.target === source.target) {
      raw.push(...before.raw);
      items.push(...before.items);
    } else {
      for (const { key } of before.raw) await removeRaw(files, key);
      await files.remove(place);
    }
  }

  const keep = () =>
    writeJson(files, place, {
      target: source.target,
      kept_at: ctx.clock.now().toISOString(),
      items,
      raw,
    });
  const handOver = async () => {
    for (const one of raw) run.keep(one);
    await files.remove(place);
  };
  /** One after the other: two that write at once could leave the older one. */
  let keeping: Promise<unknown> = Promise.resolve();

  return {
    items,
    async ask(method, args, answered) {
      const { answer } = await ctx.ports.connectors.host.read(org_id, {
        provider,
        connection_id: null,
        method,
        args,
        keep_raw: true,
        onRaw: (file) => {
          raw.push(file);
          if (raw.length % keepsEvery === 0) keeping = keeping.then(keep);
        },
        signal: ctx.signal,
      });
      await keeping;
      const read = answered.safeParse(answer);
      if (read.success) return read.data;
      const where = read.error.issues[0]?.path.join('.') ?? '';
      throw new UnreadableError(`The answer has another form than expected${where && `, at ${where}`}`);
    },
    async end(work) {
      try {
        const answer = await work();
        await keeping;
        await (isLater(answer) ? keep() : handOver());
        return answer;
      } catch (error) {
        await keeping.catch((keepError: unknown) => {
          ctx.log.warn(
            { org_id, provider, source_id: source.id, error: String(keepError) },
            'The reading checkpoint could not be kept',
          );
        });
        await (mayGoOn(error) ? keep() : handOver());
        throw error;
      }
    },
  };
}
