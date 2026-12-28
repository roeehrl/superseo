import { type RawBuilder, sql } from 'kysely';

/** Who a transaction works for: the settings of chapter 24 section 2 and chapter 27 section 20. */
export const callerKinds = ['person', 'person_agent', 'platform_agent', 'job', 'support'] as const;
export type CallerKind = (typeof callerKinds)[number];

export interface Caller {
  kind: CallerKind;
  app: 'app' | 'admin';
  /** The person, also for their agent. For a job that acts on one person's own rows: that person. */
  identityId?: string | undefined;
  /** Left out for a platform job, and on the admin app while no organization is named. */
  orgId?: string | undefined;
  /** The role in that app today. */
  role?: string | undefined;
  /** For a platform agent. */
  agentType?: string | undefined;
  runId?: string | undefined;
  productId?: string | undefined;
}

/**
 * The one statement that sets the caller. Every setting is written each time, the empty ones too, and all
 * of them last for the transaction only, so that a pooled connection carries nothing to the next caller.
 */
export function setCaller(caller: Caller, now: Date): RawBuilder<unknown> {
  return sql`select
    set_config('app.caller_kind', ${caller.kind}, true),
    set_config('app.identity_id', ${caller.identityId ?? ''}, true),
    set_config('app.app', ${caller.app}, true),
    set_config('app.org_id', ${caller.orgId ?? ''}, true),
    set_config('app.role', ${caller.role ?? ''}, true),
    set_config('app.agent_type', ${caller.agentType ?? ''}, true),
    set_config('app.run_id', ${caller.runId ?? ''}, true),
    set_config('app.product_id', ${caller.productId ?? ''}, true),
    set_config('app.now', ${now.toISOString()}, true)`;
}
