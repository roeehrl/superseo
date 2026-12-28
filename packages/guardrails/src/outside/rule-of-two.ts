/**
 * The rule of two: a run holds at most two of text from outside, private data and the power to reach
 * outward. Chapter 23 section 13, 24 section 9.2. The engine enforces it by the tools it gives, and never by
 * asking a model to behave.
 */
import {
  outsideTextFlags,
  outwardReachFlags,
  privateDataFlags,
  type SafetyProfile,
} from '@superseo/api-contract/manifest/agents';

/**
 * Whether a profile holds all three in full. "The product's own hosts" and "reading the venue" reach nobody
 * else, "staging" reaches nobody, and one lead or an account's standing is not the organization's data: those
 * narrow forms are how the table of 24 section 9.2 keeps its agents to two.
 */
export const holdsAllThree = (profile: SafetyProfile): boolean =>
  profile.outside_text !== 'no' && profile.private_data === 'yes' && profile.outward_reach === 'yes';

export interface OutwardOperation {
  readonly name: string;
  /** Whether it makes something reach the world outside: a post, a mail, a browser write, a fetch of any host. */
  readonly is_outward: boolean;
  /** `person`: it stops at the release step. */
  readonly release: 'none' | 'confirm' | 'person' | 'session';
}

/**
 * The operations that a run with this profile is given. One that holds all three keeps an outward operation
 * only when it stops at the release step, and one whose reach is `no` or `staging` keeps none that would go
 * out by itself.
 */
export function operationsFor<Operation extends OutwardOperation>(
  profile: SafetyProfile,
  operations: readonly Operation[],
  /** A browser session that carries an account's profile: `browser.act` is then a `person` line (24 section 10). */
  session: { signed_in: boolean } = { signed_in: true },
): Operation[] {
  return operations.filter(({ is_outward, release }) => {
    if (!is_outward) return true;
    const stops = release === 'person' || (release === 'session' && session.signed_in);
    if (stops) return true;
    if (profile.outward_reach === 'no' || profile.outward_reach === 'staging') return false;
    return !holdsAllThree(profile);
  });
}

/** `run.start` refuses a child with a wider profile than its parent's: which flags are wider. */
export function widerThan(parent: SafetyProfile, child: SafetyProfile): (keyof SafetyProfile)[] {
  const flags: (keyof SafetyProfile)[] = [];
  if (outsideTextFlags.indexOf(child.outside_text) > outsideTextFlags.indexOf(parent.outside_text))
    flags.push('outside_text');
  if (privateDataFlags.indexOf(child.private_data) > privateDataFlags.indexOf(parent.private_data))
    flags.push('private_data');
  if (outwardReachFlags.indexOf(child.outward_reach) > outwardReachFlags.indexOf(parent.outward_reach))
    flags.push('outward_reach');
  return flags;
}

/** The hosts that a run may fetch. A run that holds private data chooses no address of its own. */
export function fetchHostsFor(
  profile: SafetyProfile,
  hosts: { product: readonly string[]; venue: readonly string[] },
): 'any' | readonly string[] {
  if (profile.outward_reach === 'own_hosts') return hosts.product;
  if (profile.outward_reach === 'venue_reading') return hosts.venue;
  if (profile.outward_reach !== 'yes') return [];
  return profile.private_data === 'yes' ? hosts.product : 'any';
}

/** Recipients come from records, never from text: the addresses that no record holds. */
export function notInRecords(recipients: readonly string[], records: readonly string[]): string[] {
  const held = new Set(records.map((address) => address.trim().toLowerCase()));
  return recipients.filter((address) => !held.has(address.trim().toLowerCase()));
}

export type Decision = 'person' | 'automatic' | 'default';

/**
 * Who may accept what a run proposed to the fact sheet, the never-say list, an instruction layer or the
 * knowledge base. One that rests on text from outside waits for a person, whatever a setting says and however
 * long nobody answers. A fact is confirmed by a person in every case (24 section 9.3, D61).
 */
export const mayAccept = (
  proposal: { target: 'fact' | 'never_say' | 'instruction' | 'knowledge'; from_outside: boolean },
  by: Decision,
): boolean =>
  by === 'person' ||
  (!proposal.from_outside && proposal.target !== 'fact' && proposal.target !== 'never_say');
