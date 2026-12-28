/**
 * The switches that are rows of `feature_switches`. Chapter 25 section 12, chapter 27 section 18 and
 * chapter 04 section 5.
 */
import { z } from 'zod';
import type { AdminRole } from '../manifest/access.ts';
import type { AdminOperationName } from '../registry/index.ts';

export interface FeatureSwitch {
  readonly key: string;
  readonly name: string;
  readonly does: string;
  /** What a row names besides the key. `either`: an organization, or nobody for all of them. */
  readonly for: 'everyone' | 'organization' | 'either' | 'mailbox';
  /** The work that stops, as `pause.started` names it. Null for a switch that pauses nothing. */
  readonly stops: 'outbound' | 'agents' | 'browser' | 'changes' | 'connector_calls' | 'everything' | null;
  /** On stops something. The other kind lets something happen while it is on. */
  readonly on_means: 'stopped' | 'allowed';
  readonly set_with: AdminOperationName;
  readonly role: AdminRole;
  /** The variable that is its hard form (25 section 5). */
  readonly hard_form?: 'MCP' | 'OUTBOUND' | 'AGENTS';
}

export const featureSwitches = [
  {
    key: 'kill.outbound',
    name: 'Stop all sending',
    does: 'Stops every email, post and browser write of every organization',
    for: 'everyone',
    stops: 'outbound',
    on_means: 'stopped',
    set_with: 'kill.outbound',
    role: 'owner',
    hard_form: 'OUTBOUND',
  },
  {
    key: 'kill.org_agents',
    name: 'Stop the agents of one organization',
    does: 'Stops every run of one organization. A running step finishes and nothing new starts',
    for: 'organization',
    stops: 'agents',
    on_means: 'stopped',
    set_with: 'kill.org_agents',
    role: 'owner',
    hard_form: 'AGENTS',
  },
  {
    key: 'kill.browser',
    name: 'Stop browser work',
    does: 'Stops new browser sessions. Live ones are closed with their write-back',
    for: 'everyone',
    stops: 'browser',
    on_means: 'stopped',
    set_with: 'kill.browser',
    role: 'owner',
  },
  {
    key: 'read_only',
    name: 'Read only',
    does: 'Refuses every WRITE and DANGER operation',
    for: 'everyone',
    stops: 'changes',
    on_means: 'stopped',
    set_with: 'switch.set',
    role: 'owner',
  },
  {
    key: 'mcp',
    name: 'Stop connector calls',
    does: 'Refuses every call through a connector',
    for: 'everyone',
    stops: 'connector_calls',
    on_means: 'stopped',
    set_with: 'switch.set',
    role: 'owner',
    hard_form: 'MCP',
  },
  {
    key: 'cloud_signed_in',
    name: 'Signed-in sessions in the cloud',
    does: 'Lets an organization sign in to sites in the cloud browser',
    for: 'either',
    stops: null,
    on_means: 'allowed',
    set_with: 'switch.set',
    role: 'admin',
  },
  {
    key: 'abuse.sending_suspend',
    name: "Stop one organization's sending",
    does: "Stops all of one organization's sending",
    for: 'organization',
    stops: 'outbound',
    on_means: 'stopped',
    set_with: 'abuse.sending_suspend',
    role: 'admin',
  },
  {
    key: 'abuse.suspend',
    name: 'Suspend an organization',
    does: 'Its sign-in shows a notice and all its work stops',
    for: 'organization',
    stops: 'everything',
    on_means: 'stopped',
    set_with: 'abuse.suspend',
    role: 'owner',
  },
  {
    key: 'abuse.mailbox_suspend',
    name: 'Stop one mailbox',
    does: 'Stops sending from one mailbox of one organization',
    for: 'mailbox',
    stops: 'outbound',
    on_means: 'stopped',
    set_with: 'abuse.mailbox_suspend',
    role: 'admin',
  },
] as const satisfies readonly FeatureSwitch[];

export const featureSwitchSchema = z.enum(featureSwitches.map((entry) => entry.key));
export type FeatureSwitchKey = z.infer<typeof featureSwitchSchema>;

const byKey = new Map<string, FeatureSwitch>(featureSwitches.map((entry) => [entry.key, entry]));

export function featureSwitch(key: FeatureSwitchKey): FeatureSwitch {
  const entry = byKey.get(key);
  if (entry === undefined) throw new Error(`Not a switch: ${key}`);
  return entry;
}
