/**
 * What can go wrong at a provider, in one list for all of them. An adapter maps its provider's answers to
 * these, and the rest of the platform knows no other. Chapters 04 section 1, 21 section 16, 26 section 10.
 */

export type ConnectorErrorKind =
  /** The provider refuses the credential. Twice, 5 minutes apart, and the connection is lost. */
  | 'credential_refused'
  /** The provider refuses the platform's own app. That is ours to mend, and no connection is lost by it. */
  | 'app_refused'
  /** The credential is good and may not do this. The capability is marked as refused. */
  | 'forbidden'
  | 'not_found'
  /** The provider refuses what was asked. The same request is refused again. */
  | 'invalid'
  | 'rate_limited'
  /** A quota that comes back only with the provider's next period. */
  | 'quota_spent'
  | 'unavailable'
  | 'timeout'
  /** The answer does not have the form that is expected: a field is gone, or it is no answer of the API. */
  | 'unexpected_answer'
  /** A write was sent once, nobody knows whether it arrived, and the provider cannot be asked. */
  | 'unknown_outcome'
  /** The same write is being sent at this moment. */
  | 'in_progress'
  | 'not_connected'
  | 'connection_lost'
  | 'paused'
  /** The connection was given for reading alone. */
  | 'read_only'
  /** The platform's team switched the connector off (`connector.disable`). */
  | 'connector_off'
  /** The month's budget for paid reads of this connection is spent. Chapter 23 section 16. */
  | 'budget_spent'
  | 'already_connected'
  /** A person chose which resources of the account may be used, and this is not one of them. */
  | 'not_selected'
  | 'cancelled';

/** The kinds after which the same call may work later. */
const passing: ReadonlySet<ConnectorErrorKind> = new Set([
  'rate_limited',
  'quota_spent',
  'unavailable',
  'timeout',
  'in_progress',
]);

export interface ConnectorErrorFacts {
  readonly provider: string;
  /** The HTTP status, where there was an answer. */
  readonly status?: number;
  /** From when the provider takes calls again. */
  readonly retry_at?: Date;
  /**
   * Whether what was asked may have happened all the same. `no` for a request that never arrived, or that
   * the provider refused. A write is only repeated after `no`, or when it can be made safe.
   */
  readonly happened?: 'no' | 'unknown';
  /** The provider's own code of the error. */
  readonly code?: string;
}

/** Its message is in words for a person and goes into `connections.last_error`. Never a credential. */
export class ConnectorError extends Error {
  readonly kind: ConnectorErrorKind;
  readonly provider: string;
  readonly status: number | null;
  readonly retry_at: Date | null;
  readonly happened: 'no' | 'unknown';
  readonly code: string | null;

  constructor(kind: ConnectorErrorKind, message: string, facts: ConnectorErrorFacts) {
    super(message);
    this.name = 'ConnectorError';
    this.kind = kind;
    this.provider = facts.provider;
    this.status = facts.status ?? null;
    this.retry_at = facts.retry_at ?? null;
    this.happened = facts.happened ?? 'no';
    this.code = facts.code ?? null;
  }

  get may_pass(): boolean {
    return passing.has(this.kind);
  }
}

export const isConnectorError = (error: unknown, kind?: ConnectorErrorKind): error is ConnectorError =>
  error instanceof ConnectorError && (kind === undefined || error.kind === kind);
