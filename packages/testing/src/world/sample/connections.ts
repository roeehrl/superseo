/**
 * What Codonic has connected: providers and networks, the accounts it posts from, the machine that runs its browser,
 * and the places each product takes part in. Chapter 27 sections 6 and 16, the screens Connections and Accounts.
 */
import { sql } from 'kysely';
import {
  buildBrowserProfile,
  buildConnection,
  buildConnectionSecret,
  buildRunner,
  buildVaultEntry,
} from '../../builders/connections_browser.ts';
import {
  buildAccount,
  buildListeningQuery,
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenueRequest,
} from '../../builders/venue.ts';
import { codonic, people } from '../index.ts';
import { accounts, connections, products, profiles, runners, sources } from './ids.ts';
import { type Kit, list } from './kit.ts';
import type { Places } from './venues.ts';

const org_id = codonic.id;
const dana = people.dana.membershipId;
const omar = people.omar.membershipId;
const lin = people.lin.membershipId;
const MINUTE = 60_000;

type ConnectionValues = Omit<Parameters<typeof buildConnection>[1], 'org_id'>;

export async function seedConnections(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const works = (...names: string[]) => Object.fromEntries(names.map((name) => [name, { state: 'works' }]));
  const connect = async (
    key: keyof typeof connections,
    days: number,
    by: string,
    values: ConnectionValues,
  ) => {
    await buildConnection(kit, {
      id: connections[key],
      org_id,
      owner_id: by,
      state: 'healthy',
      state_at: moment(days, '10:00'),
      connected_at: moment(days, '10:00'),
      connected_by: by,
      created_at: moment(days, '09:58'),
      last_checked_at: moment(0, '06:10'),
      last_ok_at: moment(0, '06:10'),
      next_check_at: kit.ahead(1, '06:10'),
      last_used_at: moment(0, '06:12'),
      ...values,
    });
    if (values.credential_kind === 'app_installation') return;
    await buildConnectionSecret(kit, {
      org_id,
      connection_id: connections[key],
      slot: 'read',
      set_at: moment(days, '10:00'),
      set_by: by,
      last_used_at: moment(0, '06:12'),
    });
  };

  await connect('github', 90, dana, {
    provider: 'github',
    kind: 'source',
    label: 'GitHub App',
    credential_kind: 'app_installation',
    external_id: '61840022',
    external_name: 'codonic',
    scopes: ['contents:read', 'pull_requests:write', 'administration:read'],
    can_write: true,
    capabilities: works('repository', 'traffic', 'pull_request'),
    granted_resources: list([
      { ref: 'codonic/mrfix', name: 'codonic/mrfix', kind: 'repository' },
      { ref: 'codonic/pad', name: 'codonic/pad', kind: 'repository' },
      { ref: 'codonic/hopsesh', name: 'codonic/hopsesh', kind: 'repository' },
    ]),
    selected_resources: ['codonic/mrfix', 'codonic/pad', 'codonic/hopsesh'],
    last_checked_at: moment(0, '06:00'),
  });
  await connect('search_console', 89, dana, {
    provider: 'google_search_console',
    kind: 'numbers',
    label: 'Google Search Console',
    external_id: 'dana@codonic.dev',
    external_name: 'dana@codonic.dev',
    scopes: ['webmasters.readonly'],
    renews_itself: true,
    capabilities: works('search_analytics', 'url_inspection'),
    granted_resources: list([
      { ref: 'sc-domain:codonic.dev', name: 'codonic.dev', kind: 'property' },
      { ref: 'https://hopsesh.codonic.dev/', name: 'hopsesh.codonic.dev', kind: 'property' },
    ]),
    selected_resources: ['sc-domain:codonic.dev', 'https://hopsesh.codonic.dev/'],
  });
  await connect('analytics', 89, dana, {
    provider: 'google_analytics',
    kind: 'numbers',
    label: 'Google Analytics',
    external_id: 'dana@codonic.dev',
    external_name: 'dana@codonic.dev',
    scopes: ['analytics.readonly'],
    renews_itself: true,
    capabilities: works('reports'),
    granted_resources: list([
      { ref: 'properties/301220045', name: 'codonic.dev', kind: 'property' },
      { ref: 'properties/301220046', name: 'hopsesh.codonic.dev', kind: 'property' },
    ]),
    selected_resources: ['properties/301220045', 'properties/301220046'],
  });
  await connect('bing', 80, omar, {
    provider: 'bing_webmaster',
    kind: 'numbers',
    label: 'Bing Webmaster Tools',
    credential_kind: 'api_key',
    external_id: 'codonic-bing',
    external_name: 'codonic.dev',
    state: 'lost',
    state_reason: 'Bing answered 401: the key is not valid',
    state_at: moment(1, '19:02'),
    first_refused_at: moment(1, '18:02'),
    last_ok_at: moment(1, '06:10'),
    last_error: 'Bing answered 401: the key is not valid',
    last_used_at: moment(1, '18:02'),
    next_check_at: null,
    capabilities: { reports: { state: 'refused', reason: 'The key is not valid' } },
  });
  await connect('app_store', 68, dana, {
    provider: 'app_store_connect',
    kind: 'numbers',
    label: 'App Store Connect',
    credential_kind: 'api_key',
    external_id: 'team-8K2L',
    external_name: 'Codonic, team key',
    can_write: true,
    capabilities: works('reports', 'listing', 'reviews'),
    granted_resources: list([{ ref: '6480012345', name: 'Pad', kind: 'app' }]),
    selected_resources: ['6480012345'],
    last_checked_at: moment(0, '05:10'),
  });
  await connect('google_play', 68, dana, {
    provider: 'google_play',
    kind: 'numbers',
    label: 'Google Play Console',
    credential_kind: 'service_account',
    external_id: 'pad-reports@codonic.iam.example',
    external_name: 'Codonic, Play Console',
    can_write: true,
    capabilities: works('reports', 'listing', 'reviews'),
    granted_resources: list([{ ref: 'dev.codonic.pad', name: 'Pad', kind: 'app' }]),
    selected_resources: ['dev.codonic.pad'],
    last_checked_at: moment(0, '05:20'),
  });
  await connect('linkedin', 53, dana, {
    provider: 'linkedin',
    kind: 'network',
    label: 'LinkedIn',
    external_id: 'urn:li:person:dana',
    external_name: 'Dana Reyes',
    scopes: ['w_member_social'],
    can_write: true,
    capabilities: works('post', 'reply'),
    access_ends_at: kit.ahead(49, '10:00'),
    renews_itself: false,
    last_used_at: moment(4, '14:02'),
  });
  await connect('bluesky', 28, lin, {
    provider: 'bluesky',
    kind: 'network',
    label: 'Bluesky',
    credential_kind: 'app_password',
    external_id: 'did:plc:hopsesh',
    external_name: '@hopsesh.codonic.dev',
    can_write: true,
    capabilities: works('listen', 'post', 'reply'),
    last_checked_at: moment(0, '08:45'),
    last_used_at: moment(0, '08:45'),
  });
  await connect('mastodon', 28, lin, {
    provider: 'mastodon',
    host: 'mastodon.example',
    kind: 'network',
    label: 'Mastodon',
    external_id: '109911',
    external_name: '@hopsesh@mastodon.example',
    scopes: ['read', 'write:statuses'],
    can_write: true,
    capabilities: works('listen', 'post', 'reply'),
    last_checked_at: moment(0, '08:45'),
  });
  await connect('youtube', 60, omar, {
    provider: 'youtube',
    kind: 'network',
    label: 'YouTube',
    external_id: 'UCcodonic',
    external_name: 'Codonic',
    scopes: ['youtube.upload', 'youtube.force-ssl'],
    can_write: true,
    renews_itself: true,
    state: 'degraded',
    state_at: moment(0, '06:02'),
    state_reason: 'YouTube answers slowly. The last three checks took more than 20 seconds.',
    capabilities: works('upload', 'reply'),
    quota: { used: 0.03 },
    quota_read_at: moment(0, '06:02'),
  });
  const month = kit.now.toISOString().slice(0, 7);
  await connect('x', 66, omar, {
    provider: 'x',
    kind: 'network',
    label: 'X',
    credential_kind: 'api_key',
    external_id: '1500000000',
    external_name: '@codonic',
    can_write: true,
    capabilities: works('listen', 'post'),
    quota: { paid: { month, spent_micros: 8_400_000 } },
    quota_read_at: moment(0, '08:30'),
    last_used_at: moment(0, '08:30'),
  });
  await connect('dev_to', 28, lin, {
    provider: 'dev_to',
    kind: 'network',
    label: 'dev.to',
    credential_kind: 'api_key',
    external_id: 'codonic',
    external_name: 'codonic',
    can_write: true,
    state: 'paused',
    state_at: moment(3, '12:00'),
    state_reason: 'Paused by a person',
    paused_at: moment(3, '12:00'),
    paused_by: lin,
    capabilities: works('listen', 'post'),
    last_used_at: moment(5, '10:12'),
  });
  for (const [key, address, by] of [
    ['gmail_dana', 'dana@reach.codonic.dev', dana],
    ['gmail_omar', 'omar@reach.codonic.dev', omar],
  ] as const) {
    await connect(key, 36, by, {
      provider: 'gmail',
      kind: 'mail',
      label: 'Gmail',
      external_id: address,
      external_name: address,
      scopes: ['gmail.send', 'gmail.readonly'],
      can_write: true,
      renews_itself: true,
      capabilities: works('send', 'read'),
      last_used_at: moment(0, '08:48'),
    });
  }
  await buildConnection(kit, {
    org_id,
    provider: 'google_analytics',
    kind: 'numbers',
    label: 'Google Analytics, old property',
    state: 'removed',
    owner_id: omar,
    connected_at: moment(88),
    connected_by: omar,
    created_at: moment(88),
    removed_at: moment(80),
    removed_by: omar,
  });

  const reads = [
    [sources.mrfix_repository, 'github'],
    [sources.hopsesh_repository, 'github'],
    [sources.pad_app_store, 'app_store'],
    [sources.pad_play, 'google_play'],
  ] as const;
  for (const [id, key] of reads) {
    await kit.trx
      .updateTable('product_sources')
      .set({
        connection_id: connections[key],
        ...(key === 'github' ? { github_installation_id: '61840022' } : {}),
      })
      .where('org_id', '=', org_id)
      .where('id', '=', id)
      .execute();
  }
  await seedAccounts(kit, places);
  await seedRunners(kit);
  await seedPlacesOfProducts(kit, places);
}

async function seedAccounts(kit: Kit, places: Places): Promise<void> {
  const { moment, day } = kit;
  const account = (
    key: keyof typeof accounts,
    venue_id: string,
    handle: string,
    values: Omit<Parameters<typeof buildAccount>[1], 'org_id' | 'venue_id'>,
  ) =>
    buildAccount(kit, {
      id: accounts[key],
      org_id,
      venue_id,
      handle,
      standing: 'good',
      standing_at: moment(0, '04:40'),
      activity_read_at: moment(0, '04:40'),
      first_used_at: moment(40, '10:00'),
      added_by: dana,
      created_at: moment(60, '11:00'),
      ...values,
    });
  const activity = (posts: number, promotional: number, days: number, at: string) => ({
    days: 30,
    posts,
    promotional,
    last_post_at: moment(days, at).toISOString(),
  });
  await account('reddit_dana', places.reddit, 'u/dana-reyes', {
    label: 'Dana’s own account',
    owner_id: dana,
    created_on: day(6 * 365),
    karma: 2_140,
    promotional_share: 0.08,
    recent_activity: activity(50, 4, 1, '17:20'),
    runs_on: 'runner_first',
  });
  await account('hacker_news_dana', places.hacker_news, 'danareyes', {
    label: 'Dana’s own account',
    owner_id: dana,
    created_on: day(6 * 365 - 200),
    karma: 412,
    promotional_share: 0.05,
    recent_activity: activity(20, 1, 3, '20:10'),
  });
  await account('product_hunt_dana', places.product_hunt, '@danareyes', {
    label: 'Maker of Pad',
    owner_id: dana,
    created_on: day(800),
    recent_activity: activity(3, 1, 9, '09:30'),
  });
  await account('linkedin_dana', places.linkedin, 'Dana Reyes', {
    label: 'Personal profile',
    owner_id: dana,
    connection_id: connections.linkedin,
    created_on: day(9 * 365),
    promotional_share: 0.22,
    recent_activity: activity(9, 2, 4, '14:02'),
  });
  await account('x_codonic', places.x, '@codonic', {
    label: 'The organization’s account',
    is_brand_account: true,
    connection_id: connections.x,
    owner_id: omar,
    created_on: day(3 * 365),
    promotional_share: 0.46,
    over_pace_at: moment(3, '08:00'),
    recent_activity: activity(50, 23, 2, '11:00'),
    added_by: omar,
  });
  await account('bluesky_hopsesh', places.bluesky, '@hopsesh.codonic.dev', {
    label: 'The organization’s account',
    is_brand_account: true,
    connection_id: connections.bluesky,
    created_on: day(150),
    promotional_share: 0.3,
    standing: 'new',
    standing_reason: 'Younger than half a year, so it goes at half pace',
    recent_activity: activity(20, 6, 1, '20:52'),
    added_by: lin,
  });
  await account('mastodon_hopsesh', places.mastodon, '@hopsesh@mastodon.example', {
    label: 'The organization’s account',
    is_brand_account: true,
    connection_id: connections.mastodon,
    created_on: day(120),
    promotional_share: 0.25,
    standing: 'limited',
    standing_reason: 'A note was removed as advertising',
    standing_at: moment(3, '16:31'),
    recent_activity: activity(12, 3, 3, '13:05'),
    added_by: lin,
  });
  await account('youtube_codonic', places.youtube, 'Codonic', {
    label: 'Channel',
    is_brand_account: true,
    connection_id: connections.youtube,
    created_on: day(2 * 365),
    added_by: omar,
  });
  await account('dev_to_codonic', places.dev_to, 'codonic', {
    label: 'The organization’s account',
    is_brand_account: true,
    connection_id: connections.dev_to,
    created_on: day(420),
    paused_at: moment(3, '12:00'),
    paused_by: lin,
    added_by: lin,
  });
  await account('google_play_codonic', places.google_play, 'play@codonic.dev', {
    label: 'Play Console',
    is_brand_account: true,
    connection_id: connections.google_play,
    owner_id: dana,
    code_source: 'authenticator',
    code_source_set_by: dana,
    code_source_set_at: moment(8, '10:00'),
  });
  await account('app_store_codonic', places.app_store, 'Codonic', {
    label: 'App Store Connect',
    is_brand_account: true,
    connection_id: connections.app_store,
    owner_id: dana,
  });
}

async function seedRunners(kit: Kit): Promise<void> {
  const { moment } = kit;
  await buildRunner(kit, {
    id: runners.office,
    org_id,
    label: 'Mac mini, office',
    state: 'enrolled',
    image_kind: 'vm',
    version: '0.9.4',
    release_digest: `sha256:${'94'.repeat(32)}`,
    release_key_id: 'release-2026',
    signature_ok: true,
    release_installed_at: moment(3, '02:10'),
    last_update: {
      version: '0.9.4',
      at: moment(3, '02:10').toISOString(),
      stayed: true,
      took_seconds: 38,
      back_to: null,
    },
    enrolled_at: moment(29, '10:12'),
    created_at: moment(29, '10:10'),
    last_seen_at: kit.at(-20_000),
    online_since: moment(3, '07:45'),
    offline_periods: list([
      { from: moment(3, '02:10').toISOString(), until: moment(3, '07:45').toISOString() },
    ]),
    health: {
      cpu_percent: 14,
      memory_percent: 41,
      disk_free_bytes: 212_000_000_000,
      sessions: 1,
      browser_ok: true,
    },
    round_trip_ms: 38,
    last_address: '203.0.113.24',
    sealing_key: Buffer.alloc(32, 7),
  });
  await buildRunner(kit, {
    id: runners.studio_laptop,
    org_id,
    label: 'Lin’s laptop',
    enroll_started_by: lin,
    enroll_expires_at: kit.at(8 * MINUTE),
    created_at: kit.at(-2 * MINUTE),
  });
  await buildRunner(kit, {
    id: runners.old_mac,
    org_id,
    label: 'Old iMac',
    state: 'revoked',
    image_kind: 'container',
    version: '0.8.6',
    enrolled_at: moment(60, '09:00'),
    created_at: moment(60, '08:55'),
    last_seen_at: moment(29, '09:40'),
    offline_since: moment(29, '09:40'),
    revoked_at: moment(29, '10:30'),
    revoked_by: omar,
  });
  const profile = (
    key: keyof typeof profiles,
    account_id: string,
    origin: string,
    values: Partial<Parameters<typeof buildBrowserProfile>[1]>,
  ) =>
    buildBrowserProfile(kit, {
      id: profiles[key],
      org_id,
      account_id,
      state: 'ready',
      signed_in_origins: [origin],
      signed_in_by: dana,
      ...values,
    });
  const onRunner = { place: 'runner', runner_id: runners.office } as const;
  await profile('play_runner', accounts.google_play_codonic, 'https://play.google.com', {
    ...onRunner,
    state: 'needs_sign_in',
    state_reason: 'Google asked for a code by SMS',
    state_at: moment(0, '08:20'),
    signed_in_at: moment(29, '10:30'),
    last_used_at: moment(0, '08:20'),
  });
  await profile('play_cloud', accounts.google_play_codonic, 'https://play.google.com', {
    signed_in_at: moment(8, '09:00'),
    last_used_at: moment(3, '04:10'),
    keep_alive_due_at: kit.ahead(4, '04:00'),
  });
  await profile('reddit_runner', accounts.reddit_dana, 'https://www.reddit.com', {
    ...onRunner,
    signed_in_at: moment(10, '11:00'),
    last_used_at: moment(0, '07:36'),
    keep_alive_due_at: kit.ahead(3, '04:00'),
  });
  await profile('reddit_cloud', accounts.reddit_dana, 'https://www.reddit.com', {
    state: 'signing_in',
    signed_in_by: null,
    signed_in_origins: [],
  });
  for (const kind of ['password', 'totp_seed'] as const) {
    for (const runner of [true, false]) {
      await buildVaultEntry(kit, {
        org_id,
        account_id: accounts.google_play_codonic,
        ...(runner ? onRunner : { place: 'cloud' }),
        kind,
        label: kind === 'password' ? 'Google sign-in' : 'Google authenticator',
        origin: 'https://accounts.google.com',
        set_at: moment(8, '10:00'),
        set_by: dana,
        last_used_at: moment(1, '08:20'),
      });
    }
  }
}

async function seedPlacesOfProducts(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const parts = [
    [products.mrfix, 'linkedin', 0.86, 'active', accounts.linkedin_dana, 'Partners of small studios read it'],
    [products.mrfix, 'buyers', 0.8, 'active', null, 'A named person at a studio that hands sets in'],
    [products.mrfix, 'g2', 0.74, 'active', null, 'Engines cite it for “best of” questions'],
    [products.mrfix, 'capterra', 0.61, 'watching', null, 'Cited less often than G2'],
    [products.mrfix, 'x', 0.22, 'closed', null, 'Studios are not there'],
    [products.pad, 'google_play', 0.95, 'active', accounts.google_play_codonic, 'Pad is sold there'],
    [products.pad, 'app_store', 0.95, 'active', accounts.app_store_codonic, 'Pad is sold there'],
    [
      products.pad,
      'ipad',
      0.82,
      'active',
      accounts.reddit_dana,
      'People ask there how to draw on a computer',
    ],
    [products.pad, 'x', 0.6, 'active', accounts.x_codonic, 'Illustrators show their work there'],
    [products.pad, 'product_hunt', 0.55, 'paused', accounts.product_hunt_dana, 'It was launched there once'],
    [
      products.hopsesh,
      'bluesky',
      0.88,
      'active',
      accounts.bluesky_hopsesh,
      'Developers talk about agents there',
    ],
    [products.hopsesh, 'mastodon', 0.66, 'paused', accounts.mastodon_hopsesh, 'A small and careful server'],
    [products.hopsesh, 'show_hn', 0.9, 'active', accounts.hacker_news_dana, 'It can be tried at once'],
    [products.hopsesh, 'opensource', 0.58, 'watching', accounts.reddit_dana, 'One release a quarter at most'],
    [products.hopsesh, 'github', 0.71, 'active', null, 'Its issues are there'],
    [products.hopsesh, 'homebrew', 0.7, 'active', null, 'Most installs come from it'],
    [products.hopsesh, 'dev_to', 0.5, 'paused', accounts.dev_to_codonic, 'Long articles do well'],
  ] as const;
  const monday = (kit.now.getUTCDay() + 6) % 7;
  for (const [product_id, key, fit, state, account_id, fit_reason] of parts) {
    await buildProductVenue(kit, {
      org_id,
      product_id,
      venue_id: places[key],
      fit,
      fit_reason,
      state,
      state_reason: state === 'closed' ? 'Dana does not want to post there for MrFix' : null,
      account_id,
      pacing_week_start: kit.day(monday),
      last_activity_at: state === 'active' ? moment(2, '10:00') : null,
      set_by: dana,
      created_at: moment(28, '10:00'),
    });
  }
  await buildOrgVenueOverride(kit, {
    org_id,
    venue_id: places.x,
    pacing: { account_per_week: 3 },
    tightened_by: omar,
    tightened_at: moment(5, '09:00'),
    created_at: moment(5, '09:00'),
  });
  await buildOrgVenueOverride(kit, {
    org_id,
    venue_id: places.linkedin,
    text_tier: 'assisted_draft',
    tightened_by: dana,
    tightened_at: moment(40, '09:00'),
    created_at: moment(40, '09:00'),
  });
  await buildVenueRequest(kit, {
    org_id,
    name: 'An architecture community forum',
    url: 'https://forum.architecture.example',
    detail: 'Studios ask there how others check a set.',
    asked_by: dana,
    created_at: moment(3, '15:00'),
  });
  await buildVenueRequest(kit, {
    org_id,
    kind: 'report',
    venue_id: places.capterra,
    detail: 'The form asks for a phone number now.',
    state: 'answered',
    answer: 'Read again, and the entry says so.',
    answered_by: sql<string>`(select id from identities where email = 'admin@superseo.example')` as never,
    answered_at: moment(9, '12:00'),
    asked_by: lin,
    created_at: moment(11, '10:00'),
  });

  const queries = [
    [products.mrfix, 'reddit', 'check drawings before permit', 'active'],
    [products.mrfix, 'reddit', 'plan set QA', 'active'],
    [products.pad, 'reddit', 'ipad as drawing tablet for pc', 'active'],
    [products.pad, 'x', 'pen tablet ipad', 'active'],
    [products.pad, 'reddit', 'cheap pen display', 'paused'],
    [products.hopsesh, 'bluesky', 'move coding agent session', 'active'],
    [products.hopsesh, 'mastodon', 'coding agent another machine', 'active'],
    [products.hopsesh, 'hacker_news', 'agent session handoff', 'active'],
    [products.hopsesh, 'github', 'resume session on another machine', 'active'],
  ] as const;
  for (const [product_id, key, query, state] of queries) {
    await buildListeningQuery(kit, {
      org_id,
      product_id,
      venue_id: places[key],
      query,
      state,
      last_polled_at: moment(0, '08:45'),
      last_ok_at: moment(0, '08:45'),
      next_poll_at: kit.at(15 * MINUTE),
      ...(key === 'x'
        ? { reads_month: `${kit.day(0).slice(0, 7)}-01`, reads_used: 1_680, cost_micros: 8_400_000 }
        : {}),
      set_by: dana,
      created_at: moment(26, '09:00'),
    });
  }
}
