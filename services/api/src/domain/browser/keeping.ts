/** How long a recording is kept: 30 days, or sooner where the organization shortened that. Chapter 24 section 10. */
import type { Trx } from '@superseo/db';
import { recordingDays } from '../../files/kept.ts';

interface Kept {
  readonly state: string;
  readonly ended_at: Date | null;
  readonly kept_until: Date | null;
}

const day = 86_400_000;

/**
 * Reads the organization's own days. A shorter time holds for the recordings that are there already, and the
 * nightly purge goes by the same rule. A context is one of `at`, and so is `{ trx, orgId, now }` of the broker's
 * addresses, which have none.
 */
export async function keepingOf(at: { readonly trx: Trx; readonly orgId: string; readonly now: Date }) {
  const settings = await at.trx
    .selectFrom('org_settings')
    .select('recordings_kept_days')
    .where('org_id', '=', at.orgId)
    .executeTakeFirst();
  const days = settings?.recordings_kept_days ?? null;
  const keptUntil = ({ ended_at, kept_until }: Kept): Date | null => {
    if (kept_until === null || days === null || ended_at === null) return kept_until;
    return new Date(Math.min(kept_until.getTime(), ended_at.getTime() + days * day));
  };
  return {
    days,
    keptUntil,
    /** One whose time has passed is gone for everybody, also before the purge has come to it. */
    isKept(row: Kept): boolean {
      const until = keptUntil(row);
      return (row.state === 'recording' || row.state === 'stored') && (until === null || until > at.now);
    },
    /** The action log stays when a crash loses the film, for as long as the film would have been kept. */
    logIsKept(row: Kept): boolean {
      if (row.state === 'deleted') return false;
      const lost = row.kept_until === null && row.ended_at !== null;
      const until = lost
        ? new Date(row.ended_at.getTime() + Math.min(days ?? recordingDays, recordingDays) * day)
        : keptUntil(row);
      return until === null || until > at.now;
    },
  };
}
