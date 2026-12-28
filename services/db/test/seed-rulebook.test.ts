/**
 * The day-one rulebook: that every place the design names has its entry, that the entries hold together, and that a
 * deploy never changes what the platform's team has changed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { storeListingRules } from '@superseo/api-contract/manifest/guardrails';
import { answerEngines } from '@superseo/api-contract/manifest/metrics';
import {
  autopostSites,
  datedChanges,
  type NetworkRouteKey,
  networkRoutes,
  type ProviderKey,
  provider,
} from '@superseo/api-contract/manifest/providers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostsForTask, isListed } from '../../../packages/guardrails/src/browser.ts';
import {
  accountGatesShape,
  browserRuleShape,
  disclosureShape,
  pacingShape,
  venueFieldsShape,
  venueRuleShape,
} from '../../../packages/guardrails/src/shapes.ts';
import seed, { directoryKinds, readRulebook } from '../seed/60_rulebook.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const platform: Caller = { kind: 'job', app: 'admin' };
let db: TestDatabase;
const asOwner = <Result>(work: (trx: Trx) => Promise<Result>) => db.owner.transaction(platform, work);
const venuesOf = () =>
  asOwner((trx) => trx.selectFrom('venues').selectAll().orderBy('network').orderBy('community').execute());
const checksOf = () =>
  asOwner((trx) => trx.selectFrom('venue_verifications').selectAll().orderBy('id').execute());
type Venue = Awaited<ReturnType<typeof venuesOf>>[number];
let venues: Venue[];
const find = (network: string, community: string | null = null): Venue => {
  const found = venues.find((one) => one.network === network && one.community === community);
  if (found === undefined) throw new Error(`No entry for ${network} ${community ?? ''}`);
  return found;
};
const daysOf = (row: Venue) => row.last_verified_at?.toISOString().slice(0, 10) ?? null;

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(seed);
  venues = await venuesOf();
});
afterAll(() => db?.drop());

describe('the files', () => {
  it('are one row each', () => {
    const files = readRulebook();
    expect(files.length).toBeGreaterThanOrEqual(150);
    expect(venues).toHaveLength(files.length);
  });

  it('have the shapes that the checks read', () => {
    for (const row of venues) {
      pacingShape.parse(row.pacing);
      accountGatesShape.parse(row.account_gates);
      venueFieldsShape.parse(row.fields);
      venueRuleShape.array().parse(row.rules);
      browserRuleShape.parse(row.browser_rule);
      disclosureShape.nullable().parse(row.disclosure_maker);
      disclosureShape.nullable().parse(row.disclosure_ai);
    }
  });

  it('explain each word of directory_kind in the README', () => {
    const readme = readFileSync(
      fileURLToPath(new URL('../../../knowledge/rulebook/README.md', import.meta.url)),
      'utf8',
    );
    const words = [...readme.matchAll(/^\| `([a-z_]+)` \| [A-Z][^|]* \|$/gm)].map(([, word]) => word);
    for (const kind of directoryKinds) expect(words).toContain(kind);
    const used = new Set(venues.flatMap(({ directory_kind }) => directory_kind ?? []));
    expect([...used].sort()).toEqual([...directoryKinds].sort());
  });
});

/** The stores with a connection, by the provider that reads them. */
const storeProviders = {
  app_store: 'app_store_connect',
  google_play: 'google_play',
  chrome_web_store: 'chrome_web_store',
} as const satisfies Record<string, ProviderKey>;

/** The last day of a dated change: its day, or the end of the month that it names. */
function lastDayOf({ key, date, when }: (typeof datedChanges)[number]): string {
  if (date !== null) return date;
  const [, month, year] = /^([A-Z][a-z]+) (\d{4})/.exec(when) ?? [];
  const first = new Date(`1 ${month} ${year} 00:00:00Z`);
  if (Number.isNaN(first.getTime())) throw new Error(`No month in the change ${key}`);
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

describe('the places', () => {
  /** The rows of the route table that stand for several networks (13 section 5.4). */
  const members: Partial<Record<NetworkRouteKey, readonly string[]>> = {
    chat_communities: ['discord', 'slack', 'telegram'],
    stack_exchange_lobsters: ['stack_exchange', 'lobsters'],
    directories: ['indie_app_catalog'],
    forums: ['quora', 'indie_hackers', 'medium', 'substack'],
    instagram_tiktok: ['instagram', 'tiktok'],
  };
  it.each(networkRoutes)('of the route $key are there with its routes and its tier', (route) => {
    for (const network of members[route.key] ?? [route.key]) {
      const { listen_route, post_route, reply_route, text_tier } = find(network);
      // Lobsters robots.txt disallows automated listening, overriding the shared stack_exchange_lobsters row.
      const expectedListen = network === 'lobsters' ? 'by_hand' : route.listen_route;
      expect({ network, listen_route, post_route, reply_route }).toEqual({
        network,
        listen_route: expectedListen,
        post_route: route.post_route,
        reply_route: route.reply_route,
      });
      // A route table row with no tier plans no text at all.
      if (route.text_tier !== null) expect(text_tier).toBe(route.text_tier);
    }
  });

  it('are there for each answer engine, and nothing is posted to one', () => {
    for (const { key } of answerEngines) {
      expect(find(key)).toMatchObject({ listen_route: 'browser', post_route: 'none', reply_route: 'none' });
      expect(find(key).browser_rule).toMatchObject({ reads_per_hour_most: 20 });
    }
  });

  it('let a person sign in to each engine that needs an account, and share no sign-in host as their own', () => {
    // A sign-in session opens the hosts of the entry and no other (04 section 7.1).
    const signInHosts: Record<string, readonly string[]> = {
      chatgpt: ['auth.openai.com', 'accounts.google.com'],
      gemini: ['accounts.google.com'],
      claude: ['accounts.google.com'],
    };
    const withAccount = answerEngines.filter((engine) => engine.sign_in === 'sampling_account');
    expect(withAccount.map(({ key }) => key).sort()).toEqual(Object.keys(signInHosts).sort());
    for (const { key } of withAccount) {
      const { url, hosts, browser_rule } = find(key);
      const list = hostsForTask({
        venue_hosts: hosts,
        rule: browserRuleShape.parse(browser_rule),
        addresses: url === null ? [] : [url],
      });
      for (const host of signInHosts[key] ?? []) {
        expect(isListed(host, list), `${key} at ${host}`).toBe(true);
        expect(hosts).not.toContain(host);
      }
    }
  });

  it('are there for each kind of lead, with the limits of 14 section 6.2', () => {
    const limits = Object.fromEntries(
      venues
        .filter(({ network, community }) => network === 'email' && community !== null)
        .map(({ community, pacing, fields, text_tier }) => [
          community,
          [
            pacingShape.parse(pacing).messages_most,
            pacingShape.parse(pacing).days_between_messages,
            venueFieldsShape.parse(fields).body?.words_most,
            text_tier,
          ],
        ]),
    );
    expect(limits).toEqual({
      buyer: [3, { least: 3, most: 7 }, 80, 'draft_ok'],
      partner: [3, { least: 3, most: 7 }, 80, 'draft_ok'],
      editor: [undefined, undefined, undefined, 'assisted_draft'],
      creator: [2, { least: 5, most: 7 }, undefined, 'assisted_draft'],
      reviewer: [2, { least: 3, most: 7 }, 150, 'assisted_draft'],
      curator: [1, undefined, 80, 'brief_only'],
      maintainer: [0, undefined, undefined, 'brief_only'],
      contributor: [0, undefined, undefined, 'brief_only'],
    });
  });

  it('have one site of their own, the only network with pull requests', () => {
    const own = venues.filter(
      ({ community, post_route }) => community === null && post_route === 'pull_request',
    );
    expect(own.map(({ network }) => network)).toEqual(['own_site']);
    expect(own[0]).toMatchObject({ text_tier: 'draft_ok', pacing: { open_pull_requests_most: 3 } });
  });

  it('say of each site with "Let the platform post here as me" what it says and what is risked', () => {
    for (const { network } of autopostSites) {
      const site = find(network);
      expect(site.automation_rule).toBeTruthy();
      expect(site.automation_rule_read_on).not.toBeNull();
      expect(site.account_risk).toBeTruthy();
      // With the switch on it is the browser that writes, also in a community.
      for (const { browser_rule } of venues.filter((one) => one.network === network)) {
        expect(browser_rule).toMatchObject({ may_write: true });
      }
    }
    expect(find('hacker_news').automation_rule).toContain("Please don't put generated text in HN posts");
  });

  it('let the browser write nowhere else but at the engines and in a form with no sign-in', () => {
    const others = venues.filter(
      ({ network, browser_rule }) =>
        browserRuleShape.parse(browser_rule).may_write &&
        !autopostSites.some((site) => site.network === network) &&
        !answerEngines.some(({ key }) => key === network),
    );
    expect(others.map(({ network }) => network)).toEqual(['indie_app_catalog']);
    expect(others[0]).toMatchObject({ post_route: 'browser', sign_in_required: false });
  });

  it('are found by a host in one network only', () => {
    const hosts = venues.flatMap(({ network, hosts: own, url }) => [
      ...own.map((host) => ({ network, host })),
      ...(own.length === 0 && url !== null ? [{ network, host: new URL(url).hostname }] : []),
    ]);
    const within = (host: string, of: string) => host === of || host.endsWith(`.${of}`);
    const named = venues.flatMap(({ network, hosts: own }) => own.map((host) => ({ network, host })));
    const shared = named.flatMap((one) =>
      hosts
        .filter((other) => other.network !== one.network && within(other.host, one.host))
        .map((other) => `${other.host} of ${other.network} is in ${one.host} of ${one.network}`),
    );
    expect(shared).toEqual([]);
  });

  it('have a name of their own', () => {
    const names = venues.map(({ name }) => name.toLowerCase());
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  });

  it('that lie in a network have the entry of that network', () => {
    const networks = new Set(venues.filter((one) => one.is_network).map(({ network }) => network));
    for (const { network } of venues) expect(networks).toContain(network);
  });
});

describe('the stores', () => {
  it.each(storeListingRules)('$key has the limits of the listing rules', ({ key, fields }) => {
    const store = find(key);
    const own = venueFieldsShape.parse(store.fields);
    for (const { field, ...rule } of fields) {
      const { rule: words, ...limits } = rule as { rule?: string } & Record<string, unknown>;
      expect({ field, ...own[field] }).toEqual({
        field,
        ...limits,
        ...(words === undefined ? {} : { rules: [words] }),
      });
    }
    expect(store.pacing).toEqual({ listing_change: { changes: 1, days: 28 } });
  });

  it('say that their reviews are read by API where the provider gives them (11 section 4.2)', () => {
    for (const [network, key] of Object.entries(storeProviders)) {
      expect(
        provider(key).reads.some((read) => /reviews/i.test(read)),
        key,
      ).toBe(true);
      expect(find(network).listen_route, network).toBe('api');
    }
  });
});

describe('what was read, and when', () => {
  it('holds in a few entries, by their values', () => {
    expect(find('reddit', 'r/macapps')).toMatchObject({
      self_promotion: 'limited',
      rules_source: 'third_party',
      pacing: { community: { posts: 1, days: 30 } },
      account_gates: { community_karma: 10 },
      verify_state: 'verified',
    });
    expect(find('reddit', 'r/SaaS').pacing).toEqual({ community: { posts: 1, days: 60, links: 3 } });
    expect(find('reddit', 'r/opensource')).toMatchObject({
      text_tier: 'brief_only',
      account_gates: { age_days: 365 },
    });
    expect(find('lobsters')).toMatchObject({
      pacing: { share_percent_under: 25, share_window_days: 365 },
      account_gates: { age_days: 70 },
    });
    expect(find('mastodon', 'fosstodon.org').self_promotion).toBe('banned');
    expect(find('hacker_news').title_form).toBeNull();
    expect(find('hacker_news', 'show_hn').title_form).toBe('Show HN:');
    expect(daysOf(find('reddit'))).toBe('2026-12-25');
    expect(daysOf(find('hacker_news'))).toBe('2026-12-27');
  });

  it('is unverified with no day where nobody read the rules', () => {
    expect(find('reddit', 'r/ipad')).toMatchObject({
      verify_state: 'unverified',
      last_verified_at: null,
      self_promotion: null,
      rules: [],
      rules_source: null,
    });
    for (const row of venues.filter(({ verify_state }) => verify_state === 'unverified')) {
      expect(row.last_verified_at).toBeNull();
    }
    const undated = venues.filter((row) => row.verify_state === 'verified' && row.last_verified_at === null);
    expect([...new Set(undated.map(({ network }) => network))].sort()).toEqual(['email', 'own_site']);
  });

  it('is read again after 30 days where a person posts by hand, and after 30 or 90 elsewhere', () => {
    for (const { network, post_route, verify_every_days } of venues) {
      expect([30, 90], network).toContain(verify_every_days);
      if (post_route === 'by_hand') expect(verify_every_days, network).toBe(30);
    }
  });

  it('is read again after 30 days where a dated change lies ahead (13 section 5.12)', () => {
    const networkOf = (key: string | null) =>
      Object.entries(storeProviders).find(([, store]) => store === key)?.[0] ?? key;
    const ahead = datedChanges.flatMap((change) =>
      venues.filter(
        (row) => row.network === networkOf(change.provider) && (daysOf(row) ?? '') < lastDayOf(change),
      ),
    );
    expect(new Set(ahead.map(({ network }) => network))).toEqual(
      new Set(['app_store', 'google_play', 'chrome_web_store', 'reddit']),
    );
    for (const { name, verify_every_days } of ahead) expect(verify_every_days, name).toBe(30);
  });

  it('is unverified where only a search result was read', () => {
    const heard = venues.filter(({ rules }) => JSON.stringify(rules).includes('Read in a search result'));
    expect(heard.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['r/iosapps', 'Quora', 'TrustRadius']),
    );
    for (const { name, verify_state, rules_source } of heard) {
      expect({ name, verify_state, rules_source }).toEqual({
        name,
        verify_state: 'unverified',
        rules_source: 'third_party',
      });
    }
  });

  it('names the chapter that holds the rule, where the rule is of the design', () => {
    const said = JSON.stringify([find('own_site').rules, find('own_site').pacing]);
    expect(said).toContain(
      'At most 3 pull requests of the platform are open in one repository at a time (12 section 5.2)',
    );
    const lists = venues.filter(({ tier_reason }) => tier_reason?.startsWith('The maker writes the entry'));
    expect(lists).toHaveLength(9);
    for (const { name, tier_reason } of lists) expect(tier_reason, name).toContain('(12 section 5.4)');
  });

  it('asks for a word on AI only where the place asks it about the text', () => {
    // TidBITS asks how much of the app's code an AI wrote, and lets it help with the pitch.
    expect(find('tidbits').disclosure_ai).toBeNull();
    expect(JSON.stringify(find('tidbits').rules)).toContain('how much of the coding was left to an AI');
  });

  it('holds each condition without which the list of remote MCP servers merges nothing', () => {
    const { rules } = find('github', 'punkpeye/awesome-remote-mcp-servers');
    const said = JSON.stringify(rules);
    for (const words of [
      'has starred the repository',
      'badge of its connector listing',
      'authentication marker',
    ])
      expect(said).toContain(words);
  });

  it('is the first line of the history of each entry that was read', async () => {
    const checks = await checksOf();
    const dated = venues.filter(({ last_verified_at }) => last_verified_at !== null);
    expect(checks.map(({ venue_id }) => venue_id).sort()).toEqual(dated.map(({ id }) => id).sort());
    const [first] = checks.filter(({ venue_id }) => venue_id === find('lobsters').id);
    expect(first).toMatchObject({
      trigger: 'admin',
      result: 'new_entry',
      decision: null,
      pages_read: [{ url: 'https://lobste.rs/about', read_at: '2026-12-27T00:00:00.000Z' }],
    });
  });
});

describe('a second run', () => {
  it('changes nothing', async () => {
    const before = [await venuesOf(), await checksOf()];
    await asOwner(seed);
    expect([await venuesOf(), await checksOf()]).toEqual(before);
  });

  it('leaves an entry that the platform team changed, and brings back one that is missing', async () => {
    const [changed, gone] = [find('lobsters'), find('betalist')];
    await asOwner(async (trx) => {
      await trx
        .updateTable('venues')
        .set({ text_tier: 'assisted_draft', works_there: 'Changed by the team', version: 2 })
        .where('id', '=', changed.id)
        .execute();
      await trx.deleteFrom('venues').where('id', '=', gone.id).execute();
    });
    await asOwner(seed);
    const now = await venuesOf();
    expect(now).toHaveLength(venues.length);
    expect(now.find(({ id }) => id === changed.id)).toMatchObject({
      text_tier: 'assisted_draft',
      works_there: 'Changed by the team',
      version: 2,
    });
    expect(now.find(({ network }) => network === 'betalist')).toMatchObject({ name: 'BetaList' });
  });
});
