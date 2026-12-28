/**
 * The rule of two, by the tools a run is given and by what a call may do once outside text was read.
 * Chapter 22 section 1.5, chapter 23 section 13, chapter 24 sections 9.2 and 9.3.
 */
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import {
  type AgentTypeKey,
  agentType,
  heldByNoAgentType,
  ownSubagentTypes,
  type SafetyProfile,
} from '@superseo/api-contract/manifest/agents';
import { isMainOperation, type MainOperationName, mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import { fetchHostsFor, holdsAllThree, operationsFor, widerThan } from '@superseo/guardrails/outside';
import type { AgentKey } from './define.ts';

/** `runs.safety`: the flags in force, and the hosts a fetch may name. */
export interface RunSafety extends SafetyProfile {
  readonly hosts: 'any' | readonly string[];
}

/** The operations that reach a page or a search engine. They change nothing, and still a request goes out. */
const fetches = new Set<string>(['browser.search', 'browser.fetch', 'browser.read', 'venue.search']);

/**
 * Whether a call makes something reach the world outside. A `person` line does, and stops at the release step.
 * Reading the page of a signed-in session is no way out of its own: the broker holds that session to its
 * allow-list. A `confirm` line of the supervisor's list (a pull request to the product's own repository, a
 * label, a sample round with released prompts) reaches the customer's own things or sends fixed text.
 */
function isOutward(name: string, profile: SafetyProfile): boolean {
  if (name === 'browser.read' && holdsAllThree(profile)) return false;
  if (fetches.has(name)) return true;
  if (!isMainOperation(name)) return false;
  const { effect, release } = mainOperation(name);
  return effect === 'DANGER' && (release === 'person' || release === 'by_state');
}

export const reachesOutward = (name: string): boolean =>
  fetches.has(name) ||
  (isMainOperation(name) && ['person', 'by_state'].includes(mainOperation(name).release)) ||
  // For a replay these are effects outside the platform too.
  ['source.pull_request_open', 'source.label_set', 'sample.run', 'browser.session_open'].includes(name);

/** The operations a run may be offered: the type's or the mode's, less what its profile removes. */
export function offeredOperations(
  profile: SafetyProfile,
  operations: readonly MainOperationName[],
  options: { readonly custom?: boolean } = {},
): MainOperationName[] {
  const allowed = operations
    .map((name) => mainOperation(name))
    .filter(
      (entry) => entry.agents !== 'never' && !(heldByNoAgentType as readonly string[]).includes(entry.name),
    )
    .filter((entry) => options.custom !== true || ownTypeMayHold(entry.name as MainOperationName))
    .map((entry) => ({
      name: entry.name as MainOperationName,
      is_outward: isOutward(entry.name, profile),
      release: entry.release === 'by_state' ? ('session' as const) : entry.release,
    }));
  return operationsFor(profile, allowed, { signed_in: profile.private_data === 'yes' }).map(
    ({ name }) => name,
  );
}

/** An own subagent type holds no `person` line and writes nothing of the group `standing`. 22 section 15. */
export function ownTypeMayHold(name: MainOperationName): boolean {
  const { release, group, effect } = mainOperation(name);
  if (release === ownSubagentTypes.never_release || release === 'by_state') return false;
  return !(group === ownSubagentTypes.never_writes_in_group && effect !== 'READ');
}

/**
 * Whether a call may be made now. The list a run is given keeps the rule already. This holds it a second time,
 * for the state of the run: with outside text read and private data at hand, a call that would go out by itself
 * is refused, whatever the list says.
 */
export function mayCallNow(
  safety: RunSafety,
  name: string,
  readOutside: boolean,
): { readonly ok: true } | { readonly ok: false; readonly why: string } {
  if (!isOutward(name, safety)) return { ok: true };
  const release = isMainOperation(name) ? mainOperation(name).release : 'none';
  const stops = release === 'person' || (release === 'by_state' && safety.private_data === 'yes');
  if (stops) return { ok: true };
  const bounded = safety.outward_reach === 'own_hosts' || safety.outward_reach === 'venue_reading';
  if (readOutside && safety.private_data === 'yes' && !bounded) {
    return {
      ok: false,
      why: 'This run holds private data and has read text from outside. It can stage work, and nothing goes out from it.',
    };
  }
  return { ok: true };
}

/** The host of an address, or null for anything that is no http address with a host of its own. */
function hostOf(text: string): string | null {
  const url = URL.parse(text.trim());
  if (url === null || !['http:', 'https:'].includes(url.protocol) || url.hostname === '') return null;
  return url.hostname.toLowerCase();
}

/** The fields that hold an address in the input of a call that opens one. */
const addressField = /^(url|uri|href|link|address|site)(es|s)?$/i;
/** Text in any other field that a browser would read as an address, with a scheme or without one. */
const looksLikeAddress = /^\s*([a-z][a-z0-9+.-]*:|[/\\]{2})/i;
const unreadable = 'an address that cannot be read';

/** The hosts named in the input of a call that opens an address. What cannot be read counts as a foreign one. */
function hostsIn(value: unknown, isAddress = false): string[] {
  if (typeof value === 'string') {
    return isAddress || looksLikeAddress.test(value) ? [hostOf(value) ?? unreadable] : [];
  }
  if (Array.isArray(value)) return value.flatMap((held) => hostsIn(held, isAddress));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, held]) => hostsIn(held, isAddress || addressField.test(name)));
}

/** Whether a read names a session that is open already: it stays on the page that the session shows. */
const namesSession = (input: unknown): boolean =>
  typeof input === 'object' &&
  input !== null &&
  Object.entries(input).some(
    ([name, held]) => /^((browser_)?session_)?id$/.test(name) && typeof held === 'string',
  );

/** The hosts of a fetch that this run may not open. The page's own redirects are the broker's to hold. */
export function hostsRefused(safety: RunSafety, name: string, input: unknown): string[] {
  const { hosts } = safety;
  // In a signed-in session the broker's allow-list holds, which a person approved for the task.
  if (hosts === 'any' || holdsAllThree(safety) || !['browser.fetch', 'browser.read'].includes(name))
    return [];
  const named = hostsIn(input);
  if (named.length === 0 && !(name === 'browser.read' && namesSession(input))) return [unreadable];
  return named.filter((host) => !hosts.some((own) => host === own || host.endsWith(`.${own}`)));
}

/** The profile and the operations of a type, or of one of its modes. */
export function reachOf(
  key: AgentTypeKey,
  mode: string | null,
): { readonly profile: SafetyProfile; readonly operations: readonly MainOperationName[] } {
  const manifest = agentType(key);
  if (manifest.modes.length === 0) {
    if (mode !== null) throw new Error(`${key} has no modes`);
    return { profile: manifest.safety, operations: agentOperations(key) };
  }
  const found = manifest.modes.find((entry) => entry.key === mode);
  if (found === undefined) throw new Error(`${key} is started in one of its modes, and not in ${mode}`);
  return { profile: found.safety, operations: found.operations };
}

/** What an own subagent type may reach: never more than the set it was built from. */
export function ownTypeReach(
  base: AgentTypeKey,
  hasOwnServer: boolean,
): { readonly profile: SafetyProfile; readonly operations: readonly MainOperationName[] } {
  if (!(ownSubagentTypes.permission_sets as readonly string[]).includes(base)) {
    throw new Error(`An own subagent type is never built from the set of the ${base}`);
  }
  const { modes, safety } = agentType(base);
  // Outreach has no set outside its modes. An own type of it gets the one with no way out.
  const mode = modes.find((entry) => entry.safety.outward_reach === 'no');
  const profile = hasOwnServer ? ownSubagentTypes.safety_with_own_mcp_server : (mode?.safety ?? safety);
  const operations = mode?.operations ?? agentOperations(base);
  return { profile, operations: offeredOperations(profile, operations, { custom: true }) };
}

/**
 * Which flags of a child are wider than it may have. The table of 24 section 9.2 gives a supervisor subagents
 * that read the open web, which it does not do itself, so its row for a type that the parent may start is the
 * limit there. For every other pair the limit is the parent's own profile.
 */
export function widerThanAllowed(
  parent: { readonly type: AgentKey; readonly safety: SafetyProfile },
  child: {
    readonly type: AgentKey;
    readonly base: AgentTypeKey;
    readonly mode: string | null;
    readonly safety: SafetyProfile;
  },
): string[] {
  const listed =
    parent.type !== 'custom' && (agentType(parent.type).may_start as readonly string[]).includes(child.type);
  const own = parent.type === 'supervisor' && child.type === 'custom';
  if (listed) return widerThan(reachOf(child.base, child.mode).profile, child.safety);
  if (own) {
    // With its own server the type is widened in what it reads and closed to the outside.
    const [plain = [], withServer = []] = [false, true].map((hasServer) =>
      widerThan(ownTypeReach(child.base, hasServer).profile, child.safety),
    );
    return plain.length === 0 ? plain : withServer;
  }
  return widerThan(parent.safety, child.safety);
}

/** The product's own hosts: its site, its store listings, its repository and its documents. */
export async function productHosts(trx: Trx, orgId: string, productId: string | null): Promise<string[]> {
  if (productId === null) return [];
  const rows = await trx
    .selectFrom('product_sources')
    .select(['url', 'repository'])
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('removed_at', 'is', null)
    .execute();
  const hosts = rows.flatMap(({ url }) => (url === null ? [] : (hostOf(url) ?? [])));
  // A repository is given as owner/name, and is read from GitHub.
  if (rows.some(({ repository }) => repository !== null))
    hosts.push('github.com', 'raw.githubusercontent.com');
  return [...new Set(hosts)];
}

/** The hosts of one venue, for a run that reads it. */
export async function venueHosts(trx: Trx, venueId: string | null): Promise<string[]> {
  if (venueId === null) return [];
  const venue = await trx
    .selectFrom('venues')
    .select(['url', 'hosts'])
    .where('id', '=', venueId)
    .executeTakeFirst();
  return venue === undefined ? [] : [...new Set([hostOf(venue.url ?? '') ?? [], venue.hosts].flat())];
}

export const safetyOf = (
  profile: SafetyProfile,
  hosts: { product: readonly string[]; venue: readonly string[] },
): RunSafety => ({ ...profile, hosts: fetchHostsFor(profile, hosts) });
