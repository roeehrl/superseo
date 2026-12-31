/** The caller in the columns of the database and in the settings of its transaction. */
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { Caller } from '@superseo/db';

/** `orgId` is the organization of the call, which an operation of the admin server names itself. */
export function databaseCaller(caller: ApiCaller, orgId: string | null): Caller {
  const app = caller.server === 'admin' ? 'admin' : 'app';
  const org = orgId ?? undefined;
  switch (caller.kind) {
    case 'platform_agent':
      return {
        kind: 'platform_agent',
        app,
        orgId: org,
        agentType: caller.agentType,
        runId: caller.runId,
        productId: caller.productId ?? undefined,
      };
    case 'job':
      return { kind: 'job', app, orgId: org };
    default:
      return {
        kind: caller.kind,
        app,
        identityId: caller.identityId,
        orgId: org,
        role: caller.role ?? undefined,
      };
  }
}

/** The columns that say who caused an event. */
export function causedBy(caller: ApiCaller) {
  const person = 'identityId' in caller ? caller : null;
  return {
    caller_kind: caller.kind,
    identity_id: person?.identityId ?? null,
    membership_id: person?.membershipId ?? null,
    login_id: caller.kind === 'person_agent' ? caller.loginId : null,
    agent_type: caller.kind === 'platform_agent' ? caller.agentType : null,
    run_id:
      caller.kind === 'platform_agent'
        ? caller.runId
        : caller.kind === 'person_agent'
          ? (caller.runId ?? null)
          : null,
    job_kind: caller.kind === 'job' ? caller.jobKind : null,
  };
}

/** The columns by which a log names both identities. */
export function namedBy(caller: ApiCaller) {
  return {
    ...causedBy(caller),
    person_name: 'name' in caller ? caller.name : '',
    client_name: caller.kind === 'person_agent' ? caller.clientName : '',
    support_session_id: caller.kind === 'support' ? caller.supportSessionId : null,
  };
}

/** Whose idempotency keys, and whose rate limit. */
export function callerKey(caller: ApiCaller): string {
  switch (caller.kind) {
    case 'person_agent':
      return caller.loginId !== null
        ? `login:${caller.loginId}`
        : caller.tokenId !== null
          ? `token:${caller.tokenId}`
          : `companion:${caller.identityId}`;
    case 'platform_agent':
      return `run:${caller.runId}`;
    case 'job':
      return `job:${caller.jobKind}`;
    default:
      return `person:${caller.identityId}`;
  }
}
