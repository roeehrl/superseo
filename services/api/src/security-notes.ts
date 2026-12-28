/**
 * The security events that no record has and no handler sees: something shaped like a secret on its way into a log,
 * and a request to the admin server from the internet. Chapter 25 section 9 pages the owner for each. A refusal by a
 * database policy is written by `createDatabase` itself.
 */
import type { Server } from '@superseo/api-contract/ops';
import type { Clock } from '@superseo/api-contract/primitives';
import { type Database, type NoticedKind, noteSecurityEvent } from '@superseo/db';
import type { Log } from './log.ts';

const hour = 3_600_000;

export interface SecurityNotes {
  /** Writes one event of the kind, once an hour: what goes on happening does not fill the table. */
  note(kind: NoticedKind): Promise<void>;
}

/** The log is made before the database, so it may be given later. */
export function createSecurityNotes(parts: {
  readonly server: Server;
  readonly clock: Pick<Clock, 'now'>;
  readonly database: () => Database | undefined;
  readonly log: () => Log | undefined;
}): SecurityNotes {
  const last = new Map<NoticedKind, number>();
  return {
    async note(kind) {
      const now = parts.clock.now().getTime();
      const database = parts.database();
      if (database === undefined || now - (last.get(kind) ?? Number.NEGATIVE_INFINITY) < hour) return;
      last.set(kind, now);
      try {
        await database.transaction({ kind: 'job', app: parts.server === 'main' ? 'app' : 'admin' }, (trx) =>
          noteSecurityEvent(trx, kind),
        );
      } catch (error) {
        // The next one tries again.
        last.delete(kind);
        parts.log()?.error({ kind, reason: (error as Error).name }, 'A security event could not be written');
      }
    },
  };
}
