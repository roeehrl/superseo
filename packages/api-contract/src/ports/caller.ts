/** Who calls. Chapter 01 section 1, chapter 24 sections 3 and 5. Read from the database on every request. */
import type { AdminRole, LoginLevel, MainRole } from '../manifest/access.ts';
import type { AgentTypeKey } from '../manifest/agents.ts';
import type { Server } from '../ops/contract.ts';

/** Where a call came in. The `ops` tool runs an admin operation as the platform owner (25 section 5). */
export type Channel = 'app' | 'phone' | 'approval_page' | 'connector' | 'ops';

interface Person {
  readonly server: Server;
  readonly identityId: string;
  readonly name: string;
  /**
   * The organization the call works in. On the admin server: the one that the operation names in `org_id`.
   * Null for a signed-in person with no membership, and for an admin operation that names none.
   */
  readonly orgId: string | null;
  readonly membershipId: string | null;
  /** The role today, in the app of this server. Null for a signed-in person with no membership. */
  readonly role: MainRole | AdminRole | null;
  /** The organizations of a scoped platform admin. Null: all of them. */
  readonly scopeOrgIds: readonly string[] | null;
}

/** A person under their own first-party session, or the platform owner in the `ops` tool. */
export interface PersonCaller extends Person {
  readonly kind: 'person';
  readonly channel: Channel;
  /** Null in the `ops` tool, which has no session. */
  readonly sessionId: string | null;
  /** The last fresh sign-in (24 section 4). */
  readonly signedInAt: Date;
}

/** A person's agent: a login, a script's token, or the in-app Companion acting for the thread owner. */
export interface PersonAgentCaller extends Person {
  readonly kind: 'person_agent';
  readonly channel: 'connector';
  /** The lower of the approved level and what the person's role today can hold. */
  readonly level: LoginLevel;
  /** Null for a script's token or the in-app Companion. */
  readonly loginId: string | null;
  /** Null for the in-app Companion acting inside a chat run. */
  readonly tokenId: string | null;
  readonly clientId: string | null;
  readonly clientName: string;
  /** Present when the in-app Companion calls an operation from a chat run, linking audit rows to the run. */
  readonly runId?: string | null;
}

/** A system caller of one organization, with the fixed operations of its type. */
export interface PlatformAgentCaller {
  readonly kind: 'platform_agent';
  readonly server: 'main';
  readonly channel: null;
  readonly orgId: string;
  readonly agentType: AgentTypeKey;
  readonly runId: string;
  /** Null for the Orchestrator, which works across products. */
  readonly productId: string | null;
  /** What this agent may call: `agentOperations` of its type. */
  readonly operations: ReadonlySet<string>;
}

/** A worker job with no model. It calls what a decision by default or a timer has to do. */
export interface JobCaller {
  readonly kind: 'job';
  readonly server: Server;
  readonly channel: null;
  readonly orgId: string | null;
  readonly jobKind: string;
}

/** The platform owner inside a "View as" session (24 section 12). */
export interface SupportCaller extends Person {
  readonly kind: 'support';
  readonly server: 'admin';
  readonly channel: 'app';
  readonly orgId: string;
  readonly sessionId: string;
  readonly signedInAt: Date;
  readonly supportSessionId: string;
  /** Reading only, until writing is turned on with its own reason. */
  readonly mayWrite: boolean;
}

export type ApiCaller = PersonCaller | PersonAgentCaller | PlatformAgentCaller | JobCaller | SupportCaller;
export type ApiCallerKind = ApiCaller['kind'];
