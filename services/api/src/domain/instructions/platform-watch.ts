/** What is watched for 28 days after a version of a platform layer went live. Chapter 16 section 11.3. */
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { Wire } from '@superseo/api-contract/ops';
import { platformLayerKeys, type platformWatchSchema } from '@superseo/api-contract/ops/admin/instruction';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { hasRisen } from '../evaluations/playbooks.ts';
import { watchMs } from '../models/routes.ts';
import {
  layerOf,
  liveOf,
  type PlatformLayer,
  type PlatformRow,
  platformRows,
  servedBefore,
} from './platform.ts';

export type PlatformWatch = Wire<z.output<typeof platformWatchSchema>>;
type Watched = PlatformWatch['since'];

/** Whose texts are drafts that the Reviewer reads and a person may write again. */
const writers: readonly AgentTypeKey[] = ['drafter', 'outreach'];
const isWatched = ({ agent_type }: PlatformLayer): boolean =>
  agent_type === null || writers.includes(agent_type);

/** The end of the watch of the version that serves now. Null for any other, after it, and where nothing is written. */
export function watchedUntil(
  ctx: Pick<ReadContext, 'now'>,
  layer: PlatformLayer,
  row: PlatformRow,
): Date | null {
  if (!isWatched(layer) || row.state !== 'current' || row.made_current_at === null) return null;
  const until = new Date(row.made_current_at.getTime() + watchMs);
  return until > ctx.now ? until : null;
}

const signals = ['sent_back', 'rewritten', 'checks_flagged'] as const;

/** The texts whose run had one version in its prompt, in a time. */
async function readSignals(
  ctx: Pick<ReadContext, 'trx'>,
  layer: PlatformLayer,
  versionId: string,
  from: Date,
  until: Date,
): Promise<Watched> {
  const { rows } = await sql<{ signal: string; n: number; of_all: number }>`
    select signal, n, of_all
    from app.instruction_signals(${versionId}, ${layer.agent_type}, ${from}, ${until})`.execute(ctx.trx);
  const of = (signal: (typeof signals)[number]) => {
    const row = rows.find((one) => one.signal === signal);
    return { count: Number(row?.n ?? 0), of: Number(row?.of_all ?? 0) };
  };
  const day = (at: Date) => at.toISOString().slice(0, 10);
  return {
    from: day(from),
    until: day(until),
    sent_back: of('sent_back'),
    rewritten: of('rewritten'),
    checks_flagged: of('checks_flagged'),
  };
}

/**
 * The 28 days before a version went live, on the one that served then, and the time since, at most as long. Null
 * where it never served, where nothing served before it, and for a layer whose agent writes no drafts.
 */
export async function readLayerWatch(
  ctx: Pick<ReadContext, 'trx' | 'now'>,
  layer: PlatformLayer,
  row: PlatformRow,
  versions: readonly PlatformRow[],
): Promise<PlatformWatch | null> {
  const at = row.made_current_at;
  if (at === null || !isWatched(layer)) return null;
  const old = servedBefore(row, versions);
  if (old === null) return null;
  const end = new Date(Math.min(at.getTime() + watchMs, ctx.now.getTime() + 1));
  const before = await readSignals(ctx, layer, old.id, new Date(at.getTime() - watchMs), at);
  const since = await readSignals(ctx, layer, row.id, at, end);
  const risen = signals.filter((signal) => hasRisen(before[signal], since[signal]));
  return { before, since, risen, has_worsened: risen.length > 0 };
}

/**
 * The live versions of platform layers that do worse than what served before them, inside the 28 days of their watch,
 * for the job that raises the alert. Nothing is changed by it: a person decides. Read as the admin app, beside
 * `readWorsened` of the playbooks.
 */
export async function readWorsenedLayers(ctx: ReadContext) {
  const worsened = [];
  for (const layer of platformLayerKeys.map(layerOf).filter(isWatched)) {
    const versions = await platformRows(ctx, layer);
    const live = liveOf(versions);
    if (live === null || watchedUntil(ctx, layer, live) === null) continue;
    const watch = await readLayerWatch(ctx, layer, live, versions);
    if (watch === null || !watch.has_worsened) continue;
    worsened.push({
      instruction_version_id: live.id,
      layer: layer.key,
      version: live.version,
      risen: watch.risen.map((signal) => ({
        signal,
        before: watch.before[signal],
        since: watch.since[signal],
      })),
    });
  }
  return worsened;
}
