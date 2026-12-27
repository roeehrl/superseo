/**
 * A new release, from the platform's offer to what became of it (24 section 11). This program only checks the offer
 * and hands it out, when no session runs, as a file in a folder that the updater looks into. The updater is outside
 * the container it replaces: it checks the signature again, installs, waits until the new release is healthy, goes
 * back when it is not, and leaves its result in a second folder, which this program can only read.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '@superseo/api-contract/primitives';
import {
  FaultError,
  type ReleaseOffer,
  type UpdateReason,
  type UpdateResult,
  updateResultSchema,
} from '@superseo/browser-protocol';
import type { Log } from '../log.ts';
import { writeWhole } from './files.ts';
import { compareReleases, problemOfRelease, type ReleaseKeys, releaseFile } from './release.ts';

/** With sessions all day long there is no quiet moment. Then the updater's stop lets them end in its five minutes. */
export const waitsForQuietMs = 12 * 60 * 60_000;

const refusalsKept = 20;

function readResult(file: string): UpdateResult | null {
  try {
    return updateResultSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

export function createUpdates(options: {
  readonly version: string;
  readonly keys: ReleaseKeys;
  /** For the updater to read, and from it. */
  readonly offers: string;
  readonly results: string;
  /** Where this program notes what it refused itself. */
  readonly data: string;
  readonly clock: Clock;
  readonly log: Log;
}) {
  const { version: own, keys, clock, log } = options;
  const refusedFile = join(options.data, 'refused-release.json');
  const told = new Set<string>();
  let isAsked = false;
  /** What this program refused since it started: two in one moment are both told. */
  const mine: UpdateResult[] = [];
  /** The release that waits for a quiet moment. */
  let waits: ReleaseOffer | null = null;

  /**
   * What is known, the oldest first: the last try, and the last release that was refused by the updater or by this
   * program. The two are apart, so that a false release never keeps the true one of its version away.
   */
  function all(): UpdateResult[] {
    const files = [join(options.results, 'last.json'), join(options.results, 'refused.json')];
    if (mine.length === 0) files.push(refusedFile);
    return [...mine, ...files.map(readResult).filter((one) => one !== null)].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at),
    );
  }
  /** What the platform is told at the dial-in counts as told. */
  const about = (): UpdateResult | null => {
    const known = all();
    const result = known.at(-1) ?? null;
    // What lay here at the start was told before the start, or is told now.
    for (const one of isAsked ? known.slice(-1) : known) told.add(JSON.stringify(one));
    isAsked = true;
    return result;
  };

  async function refuse(offer: ReleaseOffer, reason: UpdateReason, why: string): Promise<never> {
    log.error({ version: offer.version, reason, why }, 'A release was refused');
    const isKnown = [...mine, readResult(refusedFile)].some(
      (one) => one?.version === offer.version && one.reason === reason,
    );
    if (!isKnown) {
      const result: UpdateResult = {
        version: offer.version.slice(0, 50),
        at: clock.now().toISOString(),
        stayed: false,
        took_seconds: 0,
        back_to: own,
        reason,
      };
      mine.push(result);
      if (mine.length > refusalsKept) mine.shift();
      await writeWhole(refusedFile, `${JSON.stringify(result)}\n`);
    }
    throw new FaultError(
      'invalid',
      `This machine does not install ${offer.version}. ${why}.`.slice(0, 1_000),
    );
  }

  /**
   * Takes an offer, or throws the fault that the platform reads. `quiet` resolves when no session runs. A release
   * that did not stay here once is not tried again by itself: a person may, with `superseo-runner retry`.
   */
  async function take(offer: ReleaseOffer, quiet: () => Promise<void>): Promise<void> {
    const problem = problemOfRelease(offer, keys);
    if (problem !== null) return refuse(offer, problem.reason, problem.text);
    if (compareReleases(offer.version, own) <= 0) {
      if (offer.version === own) return;
      return refuse(offer, 'older', `It is older than ${own}, which runs here`);
    }
    const tried = readResult(join(options.results, 'last.json'));
    if (tried?.version === offer.version && !tried.stayed) {
      log.warn({ version: offer.version }, 'This release did not stay here before, so it is not tried again');
      return;
    }
    const isWaiting = waits !== null;
    waits = offer;
    if (isWaiting) return;
    log.info({ version: offer.version }, 'A new release waits for a quiet moment');
    void (async () => {
      const over = new AbortController();
      await Promise.race([quiet(), clock.wait(waitsForQuietMs, over.signal).catch(() => {})]);
      over.abort();
      // A newer one may have come meanwhile.
      const next = waits ?? offer;
      waits = null;
      await writeWhole(join(options.offers, 'next.release'), releaseFile(next), 0o644);
      log.info({ version: next.version }, 'A new release was handed to the updater');
    })().catch((error: unknown) => {
      waits = null;
      log.error({ error }, 'A release was not handed to the updater');
    });
  }

  return {
    about,
    take,
    get waiting(): string | null {
      return waits?.version ?? null;
    },
    /** The oldest result that the platform has not heard of. */
    news(): UpdateResult | null {
      const result = all().find((one) => !told.has(JSON.stringify(one))) ?? null;
      if (result !== null) told.add(JSON.stringify(result));
      return result;
    },
  };
}
export type Updates = ReturnType<typeof createUpdates>;
