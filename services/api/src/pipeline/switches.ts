/**
 * The pauses and the kill switches that the pipeline itself holds. Chapter 25 section 12, chapter 28
 * section 9. What stops an effect that leaves is checked again by the sender at the moment of sending, and by
 * the release step, which read the same rows. A query that fails lets nothing through: it fails the call.
 */
import {
  askSupport,
  type FeatureSwitch,
  featureSwitches,
  refuse,
  type Server,
} from '@superseo/api-contract/ops';
import type { ApiCaller } from '@superseo/api-contract/ports';
import type { OperationEntry } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';

/** `MCP`, `OUTBOUND` and `AGENTS` of the configuration: the hard form of three switches. */
export interface HardSwitches {
  readonly mcp: boolean;
  readonly outbound: boolean;
  readonly agents: boolean;
}

export interface Switches {
  /** The switches that are on and hold for this organization, with the reason that was typed. */
  readonly on: ReadonlyMap<string, string>;
  readonly agentsPaused: boolean;
}

export async function readSwitches(trx: Trx, orgId: string | null): Promise<Switches> {
  const rows = await trx
    .selectFrom('feature_switches')
    .select(['key', 'reason'])
    .where('is_on', '=', true)
    .where('mailbox_id', 'is', null)
    .where((eb) =>
      orgId === null ? eb('org_id', 'is', null) : eb.or([eb('org_id', 'is', null), eb('org_id', '=', orgId)]),
    )
    .execute();
  const settings =
    orgId === null
      ? undefined
      : await trx
          .selectFrom('org_settings')
          .select('agents_paused')
          .where('org_id', '=', orgId)
          .executeTakeFirst();
  return {
    on: new Map(rows.map((row) => [row.key, row.reason])),
    agentsPaused: settings?.agents_paused ?? false,
  };
}

/**
 * Whether a switch that is on stops this work: one of its own, or one that stops everything of the organization, as
 * its suspension does. Whoever starts or keeps up work outside the pipeline asks this and names no switch.
 */
export const isStopped = ({ on }: Switches, work: NonNullable<FeatureSwitch['stops']>): boolean =>
  featureSwitches.some(({ key, stops }) => on.has(key) && (stops === work || stops === 'everything'));

/** The groups that lift a switch again, and so are never stopped by one. */
const lifts = new Set(['switch', 'kill']);
/** A verb that starts a run or a piece of work. A step that is running finishes, and nothing new starts. */
const startsWork = /(?:^|_)(?:start|retry|replay|fork)$/;

export function checkSwitches(
  entry: OperationEntry,
  caller: ApiCaller,
  server: Server,
  switches: Switches,
  hard: HardSwitches,
): void {
  const { on } = switches;
  const because = (key: string): string => {
    const reason = on.get(key)?.trim() ?? '';
    return reason === '' ? '' : ` The reason: ${reason}`;
  };
  if (server === 'main' && isStopped(switches, 'everything')) {
    throw refuse.paused(`This organization is suspended. ${askSupport}`);
  }
  if (caller.kind === 'person_agent' && (!hard.mcp || on.has('mcp'))) {
    throw refuse.paused(
      server === 'main'
        ? `Calls through a connector are stopped for now.${because('mcp')} ${askSupport}`
        : `The switch mcp is on.${because('mcp')}`,
    );
  }
  if (entry.effect === 'READ') return;
  if (on.has('read_only') && !(server === 'admin' && lifts.has(entry.group))) {
    throw refuse.paused(
      server === 'main'
        ? `SuperSEO is read only for now.${because('read_only')} ${askSupport}`
        : `The switch read_only is on.${because('read_only')}`,
    );
  }
  if (caller.kind === 'platform_agent' && startsWork.test(entry.verb)) {
    if (!hard.agents || on.has('kill.org_agents')) {
      throw refuse.paused(`The agents of this organization are stopped by the platform. ${askSupport}`);
    }
    if (switches.agentsPaused) {
      throw refuse.paused('The agents of this organization are paused.', {
        operation: 'org.agents_resume',
        screen: 'Control',
      });
    }
  }
}
