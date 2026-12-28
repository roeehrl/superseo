/** What the notifier stands on. The worker gives the real parts, and a test gives fakes. */

import type { Log } from '@superseo/api';
import type { JobPort, MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import { jobCall } from '../api.ts';
import type { Mailer } from './api.ts';
import type { PushPort } from './push/port.ts';

/**
 * The alarm to the platform's operator, which does not go through the notifier (25 section 9.1). It names the
 * organization and the kind of event, and never holds the text of a notice.
 */
export interface PlatformAlerts {
  page(alert: {
    /** The same key is the same alarm. */
    readonly key: string;
    readonly kind: 'stop_reached_nobody';
    readonly org_id: string;
    readonly organization: string;
    readonly event: string;
  }): Promise<void>;
}

export interface NotifierParts {
  /** As `superseo_api`. */
  readonly app: Database;
  /** As `superseo_system`, for the list of the organizations. */
  readonly system: Database;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly log: Log;
  readonly jobs: JobPort<Trx>;
  readonly machines: MachinePort<Trx>;
  readonly mailer: Mailer;
  readonly push: PushPort;
  readonly alerts: PlatformAlerts;
  /** APP_ORIGIN: every link of a notice opens a page there. */
  readonly appOrigin: string;
}

export type NotifyKind = 'notify.send' | 'notify.nudge' | 'notify.digest' | 'notify.settle';

export const callOf = (
  parts: Pick<NotifierParts, 'clock' | 'ids' | 'jobs'>,
  trx: Trx,
  jobKind: NotifyKind,
  orgId: string,
): PortCall<Trx> => jobCall({ trx, jobKind, orgId, ...pick(parts) });
const pick = ({ clock, ids, jobs }: Pick<NotifierParts, 'clock' | 'ids' | 'jobs'>) => ({ clock, ids, jobs });

export const inOrg = <Result>(
  parts: NotifierParts,
  jobKind: NotifyKind,
  orgId: string,
  work: (call: PortCall<Trx>) => Promise<Result>,
): Promise<Result> =>
  parts.app.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
    work(callOf(parts, trx, jobKind, orgId)),
  );
