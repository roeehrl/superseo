/** How long each kind of file is kept, and how long an address is good. Chapter 02 section 5, 27 section 17. */
import { type TimerKey, timer } from '@superseo/api-contract/manifest/timers';

const day = 86_400_000;
const unitMs: Readonly<Record<string, number>> = { minute: 60_000, hour: 3_600_000, day };

function timerMs(key: TimerKey): number {
  const { lasts } = timer(key);
  const count = lasts?.counts[0];
  const size = lasts === null || lasts === undefined ? undefined : unitMs[lasts.unit];
  if (count === undefined || size === undefined) throw new Error(`The timer ${key} has no length`);
  return count * size;
}

/** A download address, and an upload address: 5 minutes (24 section 2). */
export const addressSeconds = timerMs('file_address') / 1000;

export type FileKind = 'export' | 'upload' | 'capture' | 'trace';

/**
 * The `expires_at` of a new row of `files`. An export is kept 7 days, and an exported trace is an export. An
 * upload or a capture stays as long as an asset uses it, and has none.
 */
export function expiresAt(kind: FileKind, madeAt: Date): Date | null {
  if (kind === 'upload' || kind === 'capture') return null;
  return new Date(madeAt.getTime() + timerMs('export_expiry'));
}

/** A recording: 30 days after it ends (24 section 10). The organization can shorten that. */
export const recordingDays = 30;

/** A collector's raw file, a screenshot and an accessibility tree: 13 months (27 sections 13 and 16). */
export const rawFileMonths = 13;

/** The moment before which a raw file is past its time. `shortened` is `raw_files_kept_days`. */
export function rawFilesDueBefore(now: Date, shortened: number | null): Date {
  const usual = new Date(now);
  usual.setUTCMonth(usual.getUTCMonth() - rawFileMonths);
  if (shortened === null) return usual;
  const sooner = new Date(now.getTime() - shortened * day);
  return sooner > usual ? sooner : usual;
}
