/**
 * The kill switches where work starts, and again as anything leaves. Chapter 25 section 12, chapter 28
 * section 9. Work that a switch stops waits: its job is queued again and is not dropped. A switch that
 * cannot be read lets nothing through, since the query then fails the job.
 */

import { type JobKind, job, jobUsesModel } from '@superseo/api-contract/manifest/jobs';
import { type FeatureSwitch, featureSwitches } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import { type HardSwitches, type LeavesFrom, pauseOn, readSwitches } from './api.ts';

export interface Holds {
  /** An agent's run or another call of a model: AGENTS, `kill.org_agents` and the organization's own pause. */
  readonly agents?: boolean;
  /** Something leaves: OUTBOUND, `kill.outbound`, `abuse.sending_suspend` and the organization's own pause. */
  readonly outbound?: boolean;
  /** It opens a browser session: `kill.browser`. */
  readonly browser?: boolean;
}

/** Checks and readings that a person's own work rests on, and which 25 section 12 leaves running. */
const goesOnWithoutAgents: ReadonlySet<JobKind> = new Set([
  'draft.run_checks',
  'release.second_reader',
  'asset.demo_check',
  'knowledge.embed',
]);

export function holdsOf(kind: JobKind): Holds {
  const { queue } = job(kind);
  return {
    agents: (kind.startsWith('run.') || jobUsesModel(kind)) && !goesOnWithoutAgents.has(kind),
    outbound: kind.startsWith('send.'),
    browser: queue === 'browser_account' && !kind.startsWith('send.'),
  };
}

const switches: readonly FeatureSwitch[] = featureSwitches;
const stopping = (key: string): FeatureSwitch['stops'] =>
  switches.find((entry) => entry.key === key && entry.on_means === 'stopped')?.stops ?? null;

/**
 * Why a job may not start now, or null. `trx` is a transaction of the organization, or of the platform for a
 * job that names none.
 */
export async function heldBy(
  trx: Trx,
  orgId: string | null,
  hard: HardSwitches,
  holds: Holds,
): Promise<string | null> {
  if (holds.agents === true && !hard.agents) return 'AGENTS is off';
  if (holds.outbound === true && !hard.outbound) return 'OUTBOUND is off';
  const { on, agentsPaused } = await readSwitches(trx, orgId);
  for (const key of on.keys()) {
    const stops = stopping(key);
    if (stops === 'everything') return key;
    if (stops === 'agents' && holds.agents === true) return key;
    if (stops === 'outbound' && holds.outbound === true) return key;
    if (stops === 'browser' && holds.browser === true) return key;
    if (stops === 'changes' && (holds.agents === true || holds.outbound === true || holds.browser === true)) {
      return key;
    }
  }
  if (orgId === null) return null;
  if (holds.agents === true && agentsPaused) return 'the organization paused its agents';
  if (holds.outbound === true) {
    const settings = await trx
      .selectFrom('org_settings')
      .select('outbound_paused')
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    if (settings?.outbound_paused === true) return 'the organization paused its outbound work';
  }
  return null;
}

/** Thrown where something was about to leave and a switch holds it. The runner queues the job again. */
export class HeldError extends Error {
  override name = 'HeldError';
}

/** The last check, in the transaction that marks an item as leaving. It throws, so that nothing is marked. */
export async function checkLeaving(
  trx: Trx,
  orgId: string,
  hard: HardSwitches,
  from: Partial<LeavesFrom>,
): Promise<void> {
  const none = { product_id: null, venue_id: null, account_id: null, mailbox_id: null, route: null };
  const reason = await pauseOn(trx, orgId, hard, { ...none, ...from });
  if (reason !== null) throw new HeldError(reason);
}
