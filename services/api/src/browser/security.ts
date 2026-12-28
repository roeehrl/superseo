/**
 * What the platform puts on the security list about the machines of its browsers: ids alone, for the alerts of the
 * platform and for the organization that owns the runner (24 sections 13 and 16).
 */
import { asJob } from '../domain/machines/call.ts';
import type { BrowserParts } from './parts.ts';

export type MachineEvent =
  /** Two machines with one key were connected at the same time. */
  | 'runner_two_connections'
  /** It came with another key for the secrets than the one that was enrolled. */
  | 'runner_key_changed'
  /** It was offered a release that the owner of the release keys did not sign. */
  | 'runner_release_refused';

/**
 * In a transaction of its own, because what was noticed stands whatever becomes of the dial-in. The machine is
 * refused or closed all the same when the list cannot be written, and then the log says so. Null for both: the
 * cloud broker, whose event is the platform's own.
 */
export async function noteMachine(
  { api }: Pick<BrowserParts, 'api'>,
  runner: { readonly id: string; readonly org_id: string } | null,
  kind: MachineEvent,
): Promise<void> {
  const { database, clock, ids, ports, log } = api;
  const orgId = runner?.org_id ?? null;
  const about = { runner_id: runner?.id ?? null, kind };
  log.warn(about, 'Something about a machine of the browsers is on the security list');
  try {
    const of = { server: 'main', orgId, jobKind: 'browser.broker' } as const;
    await asJob({ database, clock, ids, jobs: ports.jobs }, of, ({ trx }) =>
      trx
        .insertInto('security_events')
        .values({
          org_id: orgId,
          at: clock.now(),
          kind,
          ...(runner === null ? {} : { record_kind: 'runner', record_id: runner.id }),
        })
        .execute(),
    );
  } catch (error) {
    log.error({ ...about, error }, 'A security event was not written');
  }
}
