/**
 * Every outside service the platform connects to, reads or is paid for by: how each is connected, what it
 * reads and writes and by which route, its limits, its dated changes and how its health is checked.
 *
 * Chapter 04, the connection sections of chapters 09 to 16, chapter 22 section 16, chapter 24 section 8 and
 * chapter 25 section 4. A source written `mockup <name>` is a screen of `mockups/screens`, used where the
 * chapters name a thing and not its exact word, such as an OAuth scope.
 *
 * The keys are those of `connections.provider` and `provider_apps.provider`, where a chapter or the schema
 * gives one (`google_search_console`). Every other key is a handle of this manifest. An empty list or a
 * null means that the design states nothing.
 */
import { z } from 'zod';
import type { AdminOperationName, MainOperationName } from '../registry/index.ts';
import type { TextTier } from './guardrails.ts';

/** The values of `connections.credential_kind`. */
export type CredentialKind =
  'oauth' | 'api_key' | 'service_account' | 'app_installation' | 'app_password' | 'none';

/** The values of `connections.kind`: the group a connection is shown in. Chapter 18b section 3.1. */
export type ConnectionKind = 'source' | 'numbers' | 'network' | 'mail';

/** How something leaves. The two browser routes are one `browser` value in `venues` and `placements`. */
export type WriteRoute = 'api' | 'by_hand' | 'browser_signed_in' | 'browser_open_web' | 'pull_request';

/** The values of `venues.listen_route`, `post_route` and `reply_route`. */
export type VenueRoute = 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none';

/**
 * What a provider is to the platform.
 *   customer_connection  a person of the organization connects it on `Connections`
 *   sampling_account     an `accounts` row with a browser profile, kept for sampling only
 *   public_source        read with no credential of the customer's
 *   place                somewhere text or a listing goes, with no connection
 *   platform_service     a service the platform itself holds a credential at, or is configured with
 */
export type ProviderRole =
  'customer_connection' | 'sampling_account' | 'public_source' | 'place' | 'platform_service';

interface NetworkRouteEntry {
  key: string;
  name: string;
  listening: string;
  post: string;
  reply: string;
  listen_route: VenueRoute;
  post_route: VenueRoute;
  reply_route: VenueRoute;
  text_tier: TextTier | null;
  /** The tier on the organization's own channel, where it differs. Chapter 13 section 5.3. */
  own_channel_tier: TextTier | null;
  source: string;
  note?: string;
}

/**
 * The default route and text tier of each network, in the order of the table of chapter 13 section 5.4,
 * which follows chapter 04 section 4. The rulebook (`venues`) is filled from these, and an organization's
 * admin may override a route.
 */
export const networkRoutes = [
  {
    key: 'x',
    name: 'X',
    listening: 'API, paid per read',
    post: 'API. 0.015 dollars a post, 0.20 with a link',
    reply: 'By hand',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'by_hand',
    text_tier: 'draft_ok',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
    note: 'Draft ok for original posts, Assisted draft for replies',
  },
  {
    key: 'reddit',
    name: 'Reddit',
    listening: 'Its own monitor through the browser, or an alert service',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'browser',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
    note: 'Brief only where the community bans generated text',
  },
  {
    key: 'hacker_news',
    name: 'Hacker News',
    listening: 'API and search, free',
    post: 'By hand, in the maker’s words',
    reply: 'By hand',
    listen_route: 'api',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'brief_only',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'product_hunt',
    name: 'Product Hunt',
    listening: 'API, read only',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'api',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'linkedin',
    name: 'LinkedIn',
    listening: 'None',
    post: 'API',
    reply: 'API, for a post whose address is known',
    listen_route: 'none',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'draft_ok',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'bluesky',
    name: 'Bluesky',
    listening: 'API',
    post: 'API',
    reply: 'API',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'assisted_draft',
    own_channel_tier: 'draft_ok',
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'mastodon',
    name: 'Mastodon',
    listening: 'API',
    post: 'API',
    reply: 'API',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'assisted_draft',
    own_channel_tier: 'draft_ok',
    source: '13 §5.4, 04 §4',
    note: 'Some servers allow no commercial promotion at all, and are `banned` for product posts',
  },
  {
    key: 'youtube',
    name: 'YouTube',
    listening: 'API, within quota',
    post: 'API',
    reply: 'API',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'assisted_draft',
    own_channel_tier: 'draft_ok',
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'github',
    name: 'GitHub issues and discussions',
    listening: 'API',
    post: 'API, as the member',
    reply: 'API, as the member',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4, 12 §5.5, 04 §4',
    note: 'With the maintainer’s own connection, never the platform’s app',
  },
  {
    key: 'dev_to',
    name: 'dev.to',
    listening: 'API',
    post: 'API, for articles',
    reply: 'By hand',
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
    note: 'Help from AI is disclosed',
  },
  {
    key: 'chat_communities',
    name: 'Discord, Slack, Telegram',
    listening: 'None in other people’s communities',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'none',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
    note: 'In the organization’s own server a bot may listen (13 §4.1)',
  },
  {
    key: 'stack_exchange_lobsters',
    name: 'Stack Overflow, Lobsters',
    listening: 'Stack Overflow: feeds; Lobsters: by hand',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'api',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'brief_only',
    own_channel_tier: null,
    source: '13 §5.4',
    note: 'Lobsters disallows automated listening in robots.txt and sets listen_route: by_hand in its rulebook entry',
  },
  {
    key: 'directories',
    name: 'Directories and forms with no sign-in',
    listening: '',
    post: 'Browser, within guardrails',
    reply: '',
    listen_route: 'none',
    post_route: 'browser',
    reply_route: 'none',
    text_tier: 'draft_ok',
    own_channel_tier: null,
    source: '13 §5.4, 04 §4',
  },
  {
    key: 'threads',
    name: 'Threads',
    listening: 'None at first',
    post: 'API',
    reply: 'API',
    listen_route: 'none',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4',
    note: 'Keyword search returns only the member’s own posts until the application passes review (13 §4.1)',
  },
  {
    key: 'forums',
    name: 'Quora, Indie Hackers, Medium, Substack, forums',
    listening: 'Feeds or the open-web browser',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'browser',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4',
  },
  {
    key: 'facebook_groups',
    name: 'Facebook groups',
    listening: 'None',
    post: 'By hand',
    reply: 'By hand',
    listen_route: 'none',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'assisted_draft',
    own_channel_tier: null,
    source: '13 §5.4',
  },
  {
    key: 'instagram_tiktok',
    name: 'Instagram, TikTok',
    listening: 'None',
    post: 'Not planned at first: both need media and offer no listening',
    reply: '',
    listen_route: 'none',
    post_route: 'none',
    reply_route: 'none',
    text_tier: null,
    own_channel_tier: null,
    source: '13 §5.4',
  },
] as const satisfies readonly NetworkRouteEntry[];

export type NetworkRouteKey = (typeof networkRoutes)[number]['key'];

/**
 * The four sites where an admin may switch on "Let the platform post here as me" with
 * `venue.autopost_set`. Chapter 04 section 4, chapter 13 section 5.13 (D60).
 */
export const autopostSites = [
  { network: 'reddit', what: 'Posts and replies' },
  { network: 'hacker_news', what: 'Posts and replies' },
  { network: 'x', what: 'Replies' },
  { network: 'product_hunt', what: 'Posts and replies' },
] as const satisfies readonly { network: NetworkRouteKey; what: string }[];

interface WriteEntry {
  what: string;
  route: WriteRoute;
  /** What has to hold, where a chapter says. */
  when?: string;
}

interface ProviderEntry {
  key: string;
  name: string;
  role: ProviderRole;
  /** The group of its connection, null where no `connections` row is made. */
  connection_kind: ConnectionKind | null;
  connect: {
    credential: CredentialKind;
    steps: string;
    /** OAuth scopes or app permissions, in the provider's words. */
    scopes: readonly string[];
  };
  /**
   * What the platform itself holds there, as `AdminConnectors` shows it: its own app or key, or the fact
   * that it holds none. `own_instance`: the platform runs the service itself, which needs no credential and is
   * checked like an app of the platform. Null where the screen does not list it.
   */
  platform_credential: 'held' | 'none' | 'own_instance' | null;
  reads: readonly string[];
  writes: readonly WriteEntry[];
  gaps: string | null;
  /** The row of `networkRoutes` that gives the default route and text tier for posting. */
  posting: NetworkRouteKey | null;
  rate_and_pacing: readonly string[];
  /** What the health check of this provider looks at, beside the rules of `connectionHealth`. */
  health: readonly string[];
  source: string;
  note?: string;
}

const none = { credential: 'none', steps: 'None, public', scopes: [] } as const;

export const providers = [
  // Sign-in of the apps themselves
  {
    key: 'google_signin',
    name: 'Google sign-in',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'oauth',
      steps:
        'The platform’s client is configured with SIGNIN_GOOGLE_CLIENT and SIGNIN_GOOGLE_SECRET_FILE. A person signs in with Google or with an emailed link. There are no passwords',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Who the person signing in is'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '24 §4, 25 §5',
    note: 'Separate from the Google app that reads a customer’s data',
  },
  {
    key: 'google',
    name: 'Google OAuth client',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'oauth',
      steps:
        'The platform’s owner sets the client’s credential with `connector.key_set`. One client serves Search Console, Analytics, Gmail, YouTube and the Chrome Web Store. In the internal phase it is a personal or internal app, which needs no review',
      scopes: [
        'webmasters.readonly',
        'analytics.readonly',
        'gmail.send',
        'gmail.readonly',
        'youtube.upload',
        'youtube.force-ssl',
        'chromewebstore.readonly',
      ],
    },
    platform_credential: 'held',
    reads: [],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: ['A token refresh', 'Quota by API against each limit'],
    source: '04 §6, 24 §8, mockup AdminConnectors',
    note: 'Opening to other organizations means Google’s verification for reading mail, or each organization bringing its own client',
  },

  // Product sources
  {
    key: 'github',
    name: 'GitHub App',
    role: 'customer_connection',
    connection_kind: 'source',
    connect: {
      credential: 'app_installation',
      steps:
        'A person installs the SuperSEO GitHub App on the repositories they choose. A permission the App does not hold yet is asked for when the first task needs it. A member who answers issues authorizes the App once as themselves, and their replies go out with their user token.',
      scopes: [
        'metadata:read',
        'administration:read',
        'contents:write',
        'pull_requests:write',
        'issues:read',
        'discussions:read',
        'issues:write',
        'discussions:write',
        'workflows:write',
        'actions:read',
      ],
    },
    platform_credential: 'held',
    reads: [
      'Code, releases and the files that render the site. Every file an agent reads is written to the access log',
      'Views and clones for 14 days, top 10 referrers and paths',
      'Star count and history, forks, release downloads',
      'Issues, pull requests, discussions, merge events',
      'Community profile',
      'The result of the install test',
    ],
    writes: [
      { what: 'Pull requests with fixes, on a branch', route: 'api' },
      { what: 'A draft release', route: 'api' },
      {
        what: 'A reply to an issue or a discussion, as the member',
        route: 'api',
        when: 'The member’s own authorization. Never signed by the App',
      },
      { what: 'Accepted labels', route: 'api', when: 'Issues write was granted' },
      { what: 'One install-test workflow file', route: 'pull_request', when: 'Workflows write was granted' },
      {
        what: 'Topics, description and homepage',
        route: 'api',
        when: 'Administrator confirmation and Administration write permission on the selected repository',
      },
      { what: 'Social preview', route: 'by_hand' },
      {
        what: 'A reviewed addition to a supported list from an installed fork',
        route: 'pull_request',
        when: 'Individual approval and member authorization on a verified list that permits prepared text',
      },
      { what: 'Other third-party contributions', route: 'by_hand' },
    ],
    gaps: 'Traffic older than 14 days. Without Administration read every traffic number reads "not connected"',
    posting: 'github',
    rate_and_pacing: ['5,000 requests an hour for one installation', '30 issue searches a minute'],
    health: ['Traffic collection: an alert on the first missed day', 'At risk after 3 days with no good run'],
    source: '04 §2 and §3, 12 §4.1 and §4.2, 13 §4.1',
    note: 'The App never asks for Administration at write level. `contents:write` covers reading; chapter 04 §2 speaks of read access for the product source, and 12 §4.1 asks for read and write',
  },

  // Numbers
  {
    key: 'google_search_console',
    name: 'Google Search Console',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'oauth',
      steps:
        'Google sign-in and consent by a person. In the internal phase a service account added as a viewer of the property also works.',
      scopes: ['webmasters.readonly'],
    },
    platform_credential: null,
    reads: [
      'Clicks, impressions and position by query, page, country and device',
      'Property totals, the branded and non-branded split',
      'Impressions under the generative AI scope',
      'URL inspection: index state, chosen canonical, last crawl',
      'Sitemaps: errors, warnings, last download',
      'On screen only: query groups for AI features, manual actions, the links report',
    ],
    writes: [],
    gaps: 'Grouped AI queries are on screen only. The AI scope has no position and no query',
    posting: null,
    rate_and_pacing: [
      '25,000 rows a request',
      '50,000 rows a day per search type',
      '1,200 queries a minute per site',
      'URL inspection: 2,000 a day per site',
      'Final after 2 to 3 days. Days are counted in Pacific Time',
      'The AI scope starts on 18 May 2026. The branded split starts on 21 February 2026 and needs enough volume',
    ],
    health: [],
    source: '04 §3, 09 §4, 10 §4.4, 15 §4',
  },
  {
    key: 'google_analytics',
    name: 'Google Analytics',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'oauth',
      steps: 'Google sign-in and consent by a person.',
      scopes: ['analytics.readonly'],
    },
    platform_credential: null,
    reads: [
      'All report data, including the AI Assistant channel',
      'Sessions and key events by channel and tag',
    ],
    writes: [],
    gaps: 'Visits with no referrer. The AI Assistant channel exists from 13 May 2026 and leaves out Google’s own AI features',
    posting: null,
    rate_and_pacing: [
      'Within the property’s quota',
      'Credit moves for up to 12 days. Days are in the property’s time zone',
    ],
    health: [],
    source: '04 §3, 10 §4.4, 15 §4.2',
  },
  {
    key: 'bing_webmaster',
    name: 'Bing Webmaster Tools',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps: 'A person pastes an API key that covers all of their verified sites.',
      scopes: [],
    },
    platform_credential: 'none',
    reads: [
      'Query, page, rank, crawl and link data, the index state of an address',
      'Keyword volumes',
      'On screen only: the AI Performance report (citations, cited pages, grounding queries)',
    ],
    writes: [],
    gaps: 'AI citations are on screen only',
    posting: null,
    rate_and_pacing: [
      'No quota stated. The collector slows down on errors',
      'The AI report shows about 3 months',
    ],
    health: ['The key is checked with one read before it is saved'],
    source: '04 §3, 09 §4, 10 §4.4, 15 §4.2, mockup Connections',
  },
  {
    key: 'app_store_connect',
    name: 'App Store Connect',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps:
        'A team key issued inside the developer account, which covers every app. Enable Additional Permissions -> Access to Reports (Sales and Reports) for analytics reports. An account Admin key starts the ONGOING analytics report request once (and is not kept). Changing a listing or replying needs a second key with the App Manager role.',
      scopes: [],
    },
    platform_credential: 'none',
    reads: [
      'Impressions, page views and downloads by source, territory and campaign',
      'Usage: sessions and return after 7 days',
      'Reviews',
      'Listing fields and ratings',
    ],
    writes: [
      {
        what: 'Name, subtitle, description, keyword field, screenshots, preview video, icon',
        route: 'api',
        when: 'The wider key. All but the promotional text go out with a new version through App Review',
      },
      { what: 'Listing experiment: create and start', route: 'api', when: 'The result is on screen only' },
      { what: 'Custom page, in-app event, featuring nomination', route: 'api' },
      { what: 'A reply to a review', route: 'api', when: 'One reply, editable, up to 24 hours to appear' },
      { what: 'Any of these while the connection only reads', route: 'by_hand' },
    ],
    gaps: 'Search terms and rank. Values under five. A build is never published by the platform',
    posting: null,
    rate_and_pacing: ['About 3,500 requests an hour per key', '200 reviews a call'],
    health: [
      'Report files are deleted after 35 days, and the report request stops if left unread',
      'At risk after 9 days with no good run',
    ],
    source: '04 §3, 11 §4.1 to §4.3, 15 §4',
    note: 'Which role may reply to reviews through the API, and the lowest role that reads, are assumed and tested first (11 §4.1)',
  },
  {
    key: 'google_play',
    name: 'Google Play',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'service_account',
      steps:
        'A service account invited in Users and permissions of Play Console. For monthly bulk reports in Cloud Storage, grant Account permissions -> View app information and download bulk reports (read-only) — Google can take ~24 hours to sync bucket permissions.',
      scopes: [
        'View app information and download bulk reports (read-only)',
        'Manage store presence',
        'Reply to reviews',
      ],
    },
    platform_credential: 'none',
    reads: [
      'Listings and reviews',
      'Monthly report files by search term and campaign, and ratings',
      'Android vitals',
      'On screen only: listing clicks, benchmarks, experiment results',
    ],
    writes: [
      {
        what: 'Listing text, screenshots, icon, feature graphic',
        route: 'api',
        when: 'The wider permission. Then Google’s review',
      },
      { what: 'A reply to a review', route: 'api', when: '350 characters, within a week of the review' },
      {
        what: 'Listing experiment and custom page',
        route: 'browser_signed_in',
        when: 'Console only. A yes for the item every time',
      },
      { what: 'Any of these while the connection only reads', route: 'by_hand' },
    ],
    gaps: 'Listing clicks, benchmarks and experiment results are on screen only. Without the account-level permission there are no search terms and no campaign columns',
    posting: null,
    rate_and_pacing: [
      '2,000 review replies a day',
      'The review API holds only reviews with text of the last week',
      'Monthly files are posted 3 to 7 days late. Search terms change for about 6 days. Small values read "Other"',
    ],
    health: [],
    source: '04 §3, 11 §4.1 to §4.3',
  },
  {
    key: 'chrome_web_store',
    name: 'Chrome Web Store',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: { credential: 'oauth', steps: 'Google sign-in.', scopes: ['chromewebstore.readonly'] },
    platform_credential: null,
    reads: [
      'Impressions, page views, installs, uninstalls and users by campaign and source (version 2)',
      'Reviews and the rating summary',
    ],
    writes: [
      { what: 'Listing description, screenshots, replies to reviews', route: 'by_hand' },
      { what: 'Name and summary, which are in the extension’s manifest', route: 'pull_request' },
    ],
    gaps: 'No API for listing text or for replying to reviews: both go by hand',
    posting: null,
    rate_and_pacing: ['One dimension per call', 'Statistics are kept for 2 months'],
    health: [],
    source: '04 §3 and §5, 11 §4.1 to §4.5',
    note: 'Built on API version 2 only',
  },
  {
    key: 'cdn_logs',
    name: 'Site or CDN logs (Cloudflare analytics)',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps: 'A person connects the site’s CDN. The first adapter is Cloudflare’s analytics API.',
      scopes: [],
    },
    platform_credential: null,
    reads: [
      'Hits by search crawlers and by the fetchers that act for a user, checked against published addresses',
    ],
    writes: [],
    gaps: 'A site with no such CDN shows "not connected". A user agent can be faked',
    posting: null,
    rate_and_pacing: ['Cloudflare keeps at least 31 days on every plan'],
    health: [],
    source: '10 §4.4, 15 §4.2',
    note: 'The chapter names the connection kind `cdn_logs` and no credential kind. A key is assumed',
  },
  {
    key: 'package_registries',
    name: 'npm, PyPI, crates.io, Homebrew',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: 'none',
    reads: ['Public download and install counts'],
    writes: [
      { what: 'A formula or a manifest on the project’s own tap or bucket', route: 'pull_request' },
      { what: 'Homebrew core, Scoop main, winget entries', route: 'by_hand' },
      {
        what: 'Publishing to npm, PyPI, crates.io or GitHub Releases',
        route: 'by_hand',
        when: 'The customer’s own release process',
      },
    ],
    gaps: 'Scoop and winget publish no numbers. Counts include mirrors, build machines and bots',
    posting: null,
    rate_and_pacing: [
      'PyPI statistics: 180 days',
      'crates.io: 90 days per version, one request a second',
      'Homebrew: rolling 30, 90 and 365 days',
    ],
    health: [],
    source: '04 §3 and §5, 12 §4.2 and §5.3, 15 §4.2',
  },
  {
    key: 'security_scorecard',
    name: 'Public security scorecard API',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['A repository’s scorecard'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '12 §4.2',
  },

  // The product's own site and search
  {
    key: 'customer_site',
    name: 'The product’s own sites and public pages',
    role: 'public_source',
    connection_kind: 'source',
    connect: {
      credential: 'none',
      steps: 'A link to a landing page, a store page or a public repository.',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Pages fetched plainly, and read through the open-web browser where fetching is not enough'],
    writes: [{ what: 'Changes to the site, through the repository', route: 'pull_request' }],
    gaps: null,
    posting: null,
    rate_and_pacing: ['At most 2 requests a second, under the platform’s own user agent, obeying robots.txt'],
    health: ['Reachable'],
    source: '04 §2, 09 §4, mockup Connections',
  },
  {
    key: 'indexnow',
    name: 'IndexNow',
    role: 'public_source',
    connection_kind: null,
    connect: { credential: 'none', steps: 'The IndexNow key file is in place on the site', scopes: [] },
    platform_credential: null,
    reads: [],
    writes: [{ what: 'A changed address, once the change is seen live', route: 'api' }],
    gaps: 'An answer of 200 means "received" and nothing more',
    posting: null,
    rate_and_pacing: ['No repeat within 10 minutes'],
    health: [],
    source: '09 §4 and §5.1',
  },
  {
    key: 'pagespeed_insights',
    name: 'PageSpeed Insights API',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['A lab run of a page'],
    writes: [],
    gaps: 'Used for lab runs only: Google plans to remove field data from it',
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '09 §4',
  },
  {
    key: 'crux',
    name: 'Chrome UX Report API',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['Field Core Web Vitals per page and per site, with history'],
    writes: [],
    gaps: 'No record means too little traffic',
    posting: null,
    rate_and_pacing: ['150 queries a minute', 'A rolling 28 days'],
    health: [],
    source: '09 §4',
  },
  {
    key: 'google_search_status',
    name: 'Google Search Status Dashboard',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['Ranking updates announced, running or finished'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '09 §4',
  },
  {
    key: 'search_results',
    name: 'Search results pages',
    role: 'public_source',
    connection_kind: null,
    connect: { credential: 'none', steps: 'Read through the open-web browser', scopes: [] },
    platform_credential: null,
    reads: ['Whether the product is in the top 10 for a tracked query, and whether an AI Overview appeared'],
    writes: [],
    gaps: 'First page only',
    posting: null,
    rate_and_pacing: ['Weekly, daily for up to 10 queries for 14 days around a change'],
    health: [],
    source: '09 §4',
    note: 'A results-data vendor can be plugged in behind the same collector',
  },
  {
    key: 'keyword_data',
    name: 'Keyword data source (DataForSEO)',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps: 'Bing’s free methods, or a paid source enabled by an admin with confirmation.',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Volumes and related terms'],
    writes: [],
    gaps: 'Volumes are monthly, coarse and often missing for niche terms',
    posting: null,
    rate_and_pacing: ['A paid source costs about $0.06 a request of up to 1,000 keywords'],
    health: [],
    source: '09 §4',
    note: 'No paid vendor is named',
  },
  {
    key: 'web_search',
    name: 'Web search',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'none',
      steps:
        'A search adapter in `packages/connectors`. It asks the SearXNG that the platform runs in its own stack',
      scopes: [],
    },
    // Chapter 22 section 17 leaves the provider to the build. An instance of its own needs no key.
    platform_credential: 'own_instance',
    reads: ['Addresses with short extracts, through `browser.search`'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [
      '60 a minute per organization, one a second per host',
      'One every two seconds for all organizations together, so that the engines do not block the server',
      'Free',
    ],
    health: ['Whether the instance answers, and whether at least one engine behind it does'],
    source: '22 §17, 24 §14, 25 §10',
    note: 'SearXNG, because it is free. While it is down `browser.search` is refused',
  },
  {
    key: 'journalist_requests',
    name: 'Journalist request services',
    role: 'place',
    connection_kind: null,
    connect: {
      credential: 'none',
      steps: 'No connection. The Listener reads the request services',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Journalists’ requests, each scored against the fact sheet'],
    writes: [{ what: 'An answer to one request', route: 'by_hand', when: 'Brief only' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '09 §5.4 and §6',
    note: 'No service is named as one the platform connects to',
  },

  // Networks
  {
    key: 'x',
    name: 'X',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: {
      credential: 'api_key',
      steps: 'API keys with credit, write-only. Paid per request.',
      scopes: [],
    },
    platform_credential: 'held',
    reads: [
      'Recent search by keyword (paid per read)',
      'Numbers of the organization’s own posts, private numbers only for posts of the last 30 days',
    ],
    writes: [
      { what: 'An original post', route: 'api' },
      { what: 'A reply', route: 'by_hand' },
      { what: 'A reply', route: 'browser_signed_in', when: 'An admin switched the site on (D60)' },
    ],
    gaps: 'Replies by API are closed unless the other author mentioned or quoted the account',
    posting: 'x',
    rate_and_pacing: [
      '450 searches per 15 minutes',
      '$0.005 for each post returned, the same post charged once in 24 hours',
      '$0.001 a read of the organization’s own posts',
      '$0.015 a post, $0.20 a post with a link',
      'A monthly read budget per connection, $10 by default (assumed). Search is refused when it is spent',
    ],
    health: ['The month’s read credit'],
    source: '04 §4, 13 §4.1, §4.3 and §5.4, mockup Connections',
    note: 'Whether the credential is the organization’s own key or an account under the platform’s app is not said by a chapter. The mockups show both a platform app and API keys on the connection',
  },
  {
    key: 'bluesky',
    name: 'Bluesky',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: {
      credential: 'app_password',
      steps: 'An app password for each account. No app to register.',
      scopes: [],
    },
    platform_credential: 'none',
    reads: ['Public post search, and the public stream for replies and mentions'],
    writes: [{ what: 'Posts and replies', route: 'api' }],
    gaps: null,
    posting: 'bluesky',
    rate_and_pacing: ['5,000 points an hour', 'Limits are per account'],
    health: [],
    source: '04 §4, 13 §4.1, mockup Connections and AdminConnectors',
  },
  {
    key: 'mastodon',
    name: 'Mastodon',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: {
      credential: 'oauth',
      steps:
        'Sign-in on the member’s own server. The platform registers an app on each instance. Enter your server address below.',
      scopes: ['read', 'write:statuses'],
    },
    platform_credential: 'held',
    reads: ['Hashtag streams with the member’s token. Full-text search only where the server offers it'],
    writes: [{ what: 'Posts and replies', route: 'api' }],
    gaps: 'Rules are per server',
    posting: 'mastodon',
    rate_and_pacing: ['300 requests per 5 minutes'],
    health: ['Each instance on its own'],
    source: '04 §4, 13 §4.1, mockup Connections and AdminConnectors',
  },
  {
    key: 'linkedin',
    name: 'LinkedIn',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: {
      credential: 'oauth',
      steps: 'A member’s consent for their personal profile.',
      scopes: ['openid', 'profile', 'email', 'w_member_social'],
    },
    platform_credential: 'held',
    reads: [],
    writes: [
      { what: 'A post', route: 'api' },
      { what: 'A reply to a post whose address is known', route: 'api' },
    ],
    gaps: 'No listening. Comments on the member’s own posts cannot be read: the person brings them in',
    posting: 'linkedin',
    rate_and_pacing: ['500 calls a day for the platform’s app'],
    health: ['A consent with a known end, which the platform renews where the provider lets it'],
    source: '04 §4, 13 §4.1 and §5.10, mockup Connections and AdminConnectors',
    note: 'The daily call figure is the quota the mockup shows',
  },
  {
    key: 'youtube',
    name: 'YouTube',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: {
      credential: 'oauth',
      steps: 'Google sign-in. The platform also holds an API key of the same Google project.',
      scopes: ['youtube.upload', 'youtube.force-ssl'],
    },
    platform_credential: 'held',
    reads: ['Search by keyword', 'Comments on the organization’s own videos'],
    writes: [
      { what: 'An upload', route: 'api' },
      { what: 'A comment or a reply', route: 'api' },
    ],
    gaps: null,
    posting: 'youtube',
    rate_and_pacing: ['100 searches a day', '10,000 units a day for the Google project'],
    health: ['Quota used today'],
    source: '04 §4, 13 §4.1, mockup Connections and AdminConnectors',
  },
  {
    key: 'dev_to',
    name: 'dev.to',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: { credential: 'api_key', steps: 'The author’s own API key.', scopes: [] },
    platform_credential: 'none',
    reads: ['Articles by tag and by search'],
    writes: [
      { what: 'Publish and update articles', route: 'api' },
      { what: 'A comment', route: 'by_hand' },
    ],
    gaps: null,
    posting: 'dev_to',
    rate_and_pacing: [],
    health: [],
    source: '04 §4, 13 §4.1 and §5.4, mockup Connections and AdminConnectors',
  },
  {
    key: 'reddit',
    name: 'Reddit',
    role: 'place',
    connection_kind: null,
    connect: {
      credential: 'none',
      steps:
        'No API for a new application. The keyword monitor is read in the member’s own signed-in browser profile',
      scopes: [],
    },
    platform_credential: 'held',
    reads: ['Reddit’s own keyword monitor, read only, through the browser'],
    writes: [
      { what: 'Posts and replies', route: 'by_hand' },
      { what: 'Posts and replies', route: 'browser_signed_in', when: 'An admin switched the site on (D60)' },
    ],
    gaps: 'No API. The monitor is in beta and open to eligible organizations in English-speaking countries',
    posting: 'reddit',
    rate_and_pacing: ['A community’s written cap where it has one'],
    health: [],
    source: '04 §4, 13 §4.1, §4.2 and §4.4, mockup AdminConnectors',
    note: 'The mockup shows a read-only platform app that is no longer called. The design uses no Reddit API',
  },
  {
    key: 'reddit_alert_service',
    name: 'Reddit alert service (F5Bot)',
    role: 'public_source',
    connection_kind: 'network',
    connect: {
      credential: 'api_key',
      steps: 'Matches arrive by email (free plan on F5Bot), webhook, or JSON feed/API (requires F5Bot Gold).',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Keyword matches on Reddit'],
    writes: [],
    gaps: 'No service has said how it will read Reddit after March 2027',
    posting: null,
    rate_and_pacing: ['From nothing to about $50 a month for 200 keywords'],
    health: ['Watched from 12 January 2027, when unregistered applications lose access'],
    source: '04 §4, 13 §4.1 and §4.4',
    note: 'No service is named',
  },
  {
    key: 'hacker_news',
    name: 'Hacker News',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: 'none',
    reads: ['Public search for stories and comments by keyword, and the public item API'],
    writes: [
      { what: 'Posts and comments, in the maker’s words', route: 'by_hand' },
      { what: 'Posts and comments', route: 'browser_signed_in', when: 'An admin switched the site on (D60)' },
    ],
    gaps: null,
    posting: 'hacker_news',
    rate_and_pacing: ['No limit stated. Polled every 10 minutes (assumed)'],
    health: [],
    source: '04 §4, 13 §4.1',
  },
  {
    key: 'product_hunt',
    name: 'Product Hunt',
    role: 'public_source',
    connection_kind: null,
    connect: { credential: 'api_key', steps: 'The platform’s developer token, read only', scopes: [] },
    platform_credential: 'held',
    reads: ['New launches in the product’s topics and their comments'],
    writes: [
      { what: 'Posts and comments', route: 'by_hand' },
      { what: 'Posts and comments', route: 'browser_signed_in', when: 'An admin switched the site on (D60)' },
    ],
    gaps: 'The API is for non-commercial use unless Product Hunt agrees otherwise: the owner asks before other organizations’ products are listened for',
    posting: 'product_hunt',
    rate_and_pacing: ['6,250 complexity points per 15 minutes'],
    health: [],
    source: '04 §4, 13 §4.1, mockup AdminConnectors',
  },
  {
    key: 'stack_exchange',
    name: 'Stack Overflow and its sister sites',
    role: 'public_source',
    connection_kind: null,
    connect: { credential: 'api_key', steps: 'Tag feeds and the read API with a key', scopes: [] },
    // The platform's own app or key there (13 section 4.1, 18b section 5.7).
    platform_credential: 'held',
    reads: ['Questions by tag'],
    writes: [{ what: 'Answers', route: 'by_hand' }],
    gaps: null,
    posting: 'stack_exchange_lobsters',
    rate_and_pacing: ['10,000 requests a day with a key'],
    health: [],
    source: '13 §4.1',
  },
  {
    key: 'lobsters',
    name: 'Lobsters',
    role: 'public_source',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['Public feeds by tag'],
    writes: [{ what: 'Posts and comments', route: 'by_hand' }],
    gaps: null,
    posting: 'stack_exchange_lobsters',
    rate_and_pacing: ['Under 25% promotional, by its written rule', '70 days before self-promotion'],
    health: [],
    source: '13 §2, §4.1 and §5.5',
  },

  {
    key: 'threads',
    name: 'Threads',
    role: 'customer_connection',
    connection_kind: 'network',
    connect: { credential: 'oauth', steps: 'The member’s consent.', scopes: [] },
    // The platform's own app or key there (13 section 4.1, 18b section 5.7).
    platform_credential: 'held',
    reads: ['Keyword search, which returns only the member’s own posts until the application passes review'],
    writes: [{ what: 'Posts and replies', route: 'api' }],
    gaps: 'No listening at first. No standing approval covers it',
    posting: 'threads',
    rate_and_pacing: [],
    health: [],
    source: '13 §4.1, §5.4 and §5.14',
    note: 'The route is proposed. No chapter states how it connects: a consent is assumed',
  },

  // Mail
  {
    key: 'gmail',
    name: 'Gmail',
    role: 'customer_connection',
    connection_kind: 'mail',
    connect: {
      credential: 'oauth',
      steps:
        'A person connects a mailbox kept for outreach, on a domain apart from the newsletters. Label modification access is requested only if the organization turns on labels.',
      scopes: ['gmail.send', 'gmail.readonly', 'gmail.modify'],
    },
    platform_credential: null,
    reads: [
      'Only threads the platform started, answers to its messages and delivery reports about them',
      'Three headers of any other message',
      'A sign-in code from a site’s known sender, by a fixed rule with no model, where an admin set it',
    ],
    writes: [
      {
        what: 'Sequences and answers',
        route: 'api',
        when: 'A person’s approval, or a standing approval `email_first` or `email_answer`',
      },
    ],
    gaps: 'No tracking pixel and no rewritten links',
    posting: null,
    rate_and_pacing: [
      'Ramp from 5 a day to a ceiling of 20 a day, which an admin may raise to 50 at most',
      'Google’s daily limit for the account kind. 250 units a second',
      'Monday to Friday, 08:00 to 12:00 in the recipient’s time zone, with uneven gaps of several minutes',
    ],
    health: [
      'Sending checks on connecting, daily and before a release: SPF, DKIM, DMARC, alignment, replies, sender name, separate domain, account limit',
      'Pauses itself on hard bounces, a policy block, complaints, unsubscribes, Gmail’s spam rate, a failed check, a refusal over the limit or lost access',
      'Access ends when the account’s password changes. A testing-status app’s consent ends every 7 days',
    ],
    source: '04 §6, 14 §4',
  },

  {
    key: 'google_postmaster',
    name: 'Google Postmaster Tools',
    role: 'customer_connection',
    connection_kind: 'numbers',
    connect: {
      credential: 'oauth',
      steps: 'Google sign-in and consent by a person who verified the sending domain in Postmaster Tools.',
      scopes: ['postmaster.traffic.readonly'],
    },
    platform_credential: null,
    reads: ['Google’s own reported spam rate for the sending domain'],
    writes: [],
    gaps: 'Present only at a volume Google reports on. Absent is normal',
    posting: null,
    rate_and_pacing: ['Once a day', 'Warns at 0.1% and pauses the mailbox at 0.3%'],
    health: [],
    source: '14 §4.4 and §12',
    note: 'Chapter 14 names "Google’s postmaster data" and gives no connection, scope or key',
  },

  // Stores with no connection: the public page is read
  {
    key: 'edge_addons',
    name: 'Edge Add-ons',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The public page'],
    writes: [{ what: 'The listing', route: 'by_hand' }],
    gaps: 'Numbers are on its dashboard only',
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '11 §2 and §4.1',
  },
  {
    key: 'microsoft_store',
    name: 'Microsoft Store',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The public page'],
    writes: [{ what: 'The listing', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '11 §2 and §4.1',
  },
  {
    key: 'firefox_addons',
    name: 'Firefox Add-ons',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The public page'],
    writes: [{ what: 'The listing', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '11 §2 and §4.1',
  },
  {
    key: 'setapp',
    name: 'Setapp',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The public page'],
    writes: [{ what: 'The listing', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '11 §2 and §4.1',
  },
  {
    key: 'kvr_audio',
    name: 'KVR Audio',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The public page'],
    writes: [
      {
        what: 'A product entry, or news for its forum',
        route: 'by_hand',
        when: 'Brief only where the place asks for the maker',
      },
    ],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '11 §2, §4.1 and §6',
  },
  {
    key: 'store_rank_vendor',
    name: 'Rank-tracking vendor',
    role: 'platform_service',
    connection_kind: null,
    connect: { credential: 'api_key', steps: 'Which vendor is chosen at build time', scopes: [] },
    // The platform's own app or key there (11 section 4.3, 18b section 5.7).
    platform_credential: 'held',
    reads: ['App Store keyword readings, which have no public search page'],
    writes: [],
    gaps: 'A reading is a sample, never a fact',
    posting: null,
    rate_and_pacing: ['From near $10 a month to a few hundred for an API'],
    health: [],
    source: '11 §4.3',
  },

  // Directories and review sites
  {
    key: 'mcp_registry',
    name: 'Official MCP Registry',
    role: 'place',
    connection_kind: null,
    connect: {
      credential: 'none',
      steps: 'A `server.json` under a name proven through GitHub, DNS or HTTP',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Whether the listing exists'],
    writes: [
      { what: 'The `server.json`', route: 'pull_request' },
      { what: 'Publishing it', route: 'by_hand' },
    ],
    gaps: 'In preview',
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '10 §5.6',
  },
  {
    key: 'claude_connectors_directory',
    name: 'Claude’s connectors directory',
    role: 'place',
    connection_kind: null,
    connect: { credential: 'none', steps: 'The person submits in the directory’s own portal', scopes: [] },
    platform_credential: null,
    reads: ['The listing and its health'],
    writes: [{ what: 'A listing', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '10 §5.6',
  },
  {
    key: 'chatgpt_plugin_directory',
    name: 'ChatGPT’s plugin directory',
    role: 'place',
    connection_kind: null,
    connect: { credential: 'none', steps: 'The person submits in the directory’s own portal', scopes: [] },
    platform_credential: null,
    reads: ['The listing'],
    writes: [{ what: 'A listing', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '10 §5.6',
  },
  {
    key: 'review_sites',
    name: 'G2, Capterra, TrustRadius and other review sites',
    role: 'place',
    connection_kind: null,
    connect: none,
    platform_credential: null,
    reads: ['The listing, compared with the fact sheet'],
    writes: [{ what: 'Claiming a profile and asking real users for a review', route: 'by_hand' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '08 §7 (rows b2b.profiles and b2b.reviews), 10 §5.4',
  },

  {
    key: 'directories',
    name: 'Directories on the short list',
    role: 'place',
    connection_kind: null,
    connect: {
      credential: 'none',
      steps: 'A form with no sign-in, or one inside a signed-in scope',
      scopes: [],
    },
    platform_credential: null,
    reads: ['Whether the listing is live and agrees with the fact sheet'],
    writes: [
      {
        what: 'A form with the approved listing text',
        route: 'browser_open_web',
        when: 'The text was approved by a person as an item, once. Each submission is `browser.act` with `confirm`',
      },
      {
        what: 'A form inside a signed-in scope',
        route: 'browser_signed_in',
        when: 'A person’s yes, or a standing approval of kind `directory_form`',
      },
    ],
    gaps: null,
    posting: 'directories',
    rate_and_pacing: ['The planner proposes the 10 to 20 that fit the product and no more'],
    health: [],
    source: '13 §5.4 and §6',
  },

  // AI engines, sampled through their consumer interfaces (with optional API key stand-in)
  {
    key: 'chatgpt',
    name: 'ChatGPT',
    role: 'sampling_account',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps:
        'A sampling account, one per organization, signed in by a person in its own browser profile. Memory off, no custom instructions. Optionally, connect an OpenAI API key to sample via the API.',
      scopes: [],
    },
    platform_credential: null,
    reads: [
      'The web app’s answer and sources, a new conversation for each run',
      'Optional API sampling with web search enabled',
    ],
    writes: [],
    gaps: 'A code by SMS, a CAPTCHA, a device approval or a passkey is a hand-off',
    posting: null,
    rate_and_pacing: [
      'At most 20 conversations an hour on one account (assumed)',
      'At most 180 seconds for one run',
    ],
    health: ['The canary question before a round', 'A healthy sampling account before a round opens'],
    source: '10 §4.1 and §4.2',
  },
  {
    key: 'perplexity',
    name: 'Perplexity',
    role: 'public_source',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps:
        'None for the public web app. Optionally, connect a Perplexity API key to sample via the Sonar API.',
      scopes: [],
    },
    platform_credential: null,
    reads: ['The web app’s answer and sources', 'Optional Sonar API sampling with search enabled'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: ['The pacing of its rulebook entry', 'At most 180 seconds for one run'],
    health: [
      'The canary question before a round',
      'Moves to the runner when its challenge rate in the cloud passes 10% (assumed)',
    ],
    source: '10 §4.1 and §4.2',
  },
  {
    key: 'gemini',
    name: 'Gemini',
    role: 'sampling_account',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps:
        'A sampling account. Google sign-in is a person’s hand-off by default. Optionally, connect a Gemini API key to sample via the API.',
      scopes: [],
    },
    platform_credential: null,
    reads: ['The web app’s answer and sources', 'Optional API sampling with Google Search grounding'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [
      'At most 20 conversations an hour on one account (assumed)',
      'At most 180 seconds for one run',
    ],
    health: ['The canary question before a round', 'A healthy sampling account before a round opens'],
    source: '10 §4.1 and §4.2',
  },
  {
    key: 'claude',
    name: 'Claude',
    role: 'sampling_account',
    connection_kind: 'numbers',
    connect: {
      credential: 'api_key',
      steps: 'A sampling account. Optionally, connect an Anthropic API key to sample via the API.',
      scopes: [],
    },
    platform_credential: null,
    reads: ['The web app’s answer and sources', 'Optional API sampling with web search enabled'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: [
      'At most 20 conversations an hour on one account (assumed)',
      'At most 180 seconds for one run',
    ],
    health: ['The canary question before a round', 'A healthy sampling account before a round opens'],
    source: '10 §4.1 and §4.2',
  },
  {
    key: 'google_ai_overviews',
    name: 'Google AI Overviews',
    role: 'public_source',
    connection_kind: null,
    connect: { credential: 'none', steps: 'The prompt typed as a search. No sign-in', scopes: [] },
    platform_credential: null,
    reads: ['The overview on the results page and its sources'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: ['The pacing of its rulebook entry'],
    health: ['The canary question before a round'],
    source: '10 §4.1 and §4.2',
  },

  // The platform's own services
  {
    key: 'mail',
    name: 'Mail-sending service',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'api_key',
      steps:
        'MAIL_FROM, MAIL_KEY_FILE and MAIL_REPORT_SECRET_FILE, with the three mail authentication records',
      scopes: [],
    },
    platform_credential: 'held',
    reads: ['A signed report for each message: accepted, delivered, bounced or marked as spam'],
    writes: [{ what: 'Sign-in links and every email of the notifier', route: 'api' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: ['A hard bounce marks that person’s address as failing'],
    source: '25 §4 and §5',
    note: 'No service is named. It has nothing to do with the outreach mailbox',
  },
  {
    key: 'push',
    name: 'Push service (Expo)',
    role: 'platform_service',
    connection_kind: null,
    connect: { credential: 'api_key', steps: 'PUSH_TOKEN_FILE', scopes: [] },
    platform_credential: 'held',
    reads: [],
    writes: [{ what: 'Push notices to phones', route: 'api' }],
    gaps: null,
    posting: null,
    rate_and_pacing: ['600 a second at most'],
    health: ['A device whose token is refused is removed'],
    source: '05 §6, 25 §4 and §5, mockup AdminConnectors',
  },
  {
    key: 'web_push',
    name: 'Web push',
    role: 'platform_service',
    connection_kind: null,
    connect: { credential: 'api_key', steps: 'WEBPUSH_PUBLIC_KEY and WEBPUSH_PRIVATE_KEY_FILE', scopes: [] },
    platform_credential: null,
    reads: [],
    writes: [{ what: 'Push notices to a desktop browser where the person allowed it', route: 'api' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: ['A device whose token is refused is removed'],
    source: '25 §4 and §5',
  },
  {
    key: 'files',
    name: 'File store (Cloudflare R2)',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'api_key',
      steps: 'R2_ACCOUNT, R2_BUCKET_FILES, R2_BUCKET_BACKUPS and R2_KEY_FILE',
      scopes: [],
    },
    platform_credential: 'held',
    reads: ['Its own files and backups'],
    writes: [{ what: 'Screenshots, exports, cloud recordings, raw responses, backups', route: 'api' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '00 §2, 25 §5, mockup AdminConnectors',
  },
  {
    key: 'coding_agents',
    name: 'Coding agents for install trials (Claude Code, Codex, Cursor)',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'api_key',
      steps:
        'An adapter says how one coding agent is started with no person and which key it uses. The key stays in the model proxy',
      scopes: [],
    },
    platform_credential: null,
    reads: ['The transcript, the commands and the result of a trial'],
    writes: [],
    gaps: null,
    posting: null,
    rate_and_pacing: ['After each release, once a month and on request', 'Stopped at $2.00 (assumed)'],
    health: [],
    source: '10 §4.5 and §5.6',
    note: 'The adapters are data in the admin app',
  },
  // D47, 20 section 3 `billing`, 26 section 15 and 27 section 22 row 16.
  {
    key: 'nimerpay',
    name: 'NimerPay',
    role: 'platform_service',
    connection_kind: null,
    connect: {
      credential: 'api_key',
      steps:
        'The platform’s own key and the secret of its events. An organization is known there by its own id',
      scopes: [],
    },
    platform_credential: 'held',
    reads: [
      'What the platform sells and at which price (`product`, `catalogue`)',
      'The paid plan of a customer (`customer`, `subscription`)',
      'Invoices (`invoices`)',
      'A page to pay on, and the customer’s own page (`checkout_session`, `portal_session`)',
    ],
    writes: [
      { what: 'The end of the paid plan with its period (`cancel_subscription`)', route: 'api' },
      { what: 'Taking that end back (`resume_subscription`)', route: 'api' },
      { what: 'The billing contact of a customer (`update_customer`)', route: 'api' },
      { what: 'The deletion of a customer (`delete_customer`)', route: 'api' },
    ],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: [],
    source: '20 §3, 27 §22, 26 §15',
    note: 'Cards, invoices and documents stay there. Its signed events come to /hooks/nimerpay',
  },
  {
    key: 'outside_checker',
    name: 'Outside checker of the worker',
    role: 'platform_service',
    connection_kind: null,
    connect: { credential: 'none', steps: 'The worker reports to it every 5 minutes', scopes: [] },
    platform_credential: null,
    reads: [],
    writes: [{ what: 'A heartbeat', route: 'api' }],
    gaps: null,
    posting: null,
    rate_and_pacing: [],
    health: ['Silence for 10 minutes pages'],
    source: '25 §9',
    note: 'No service is named',
  },
] as const satisfies readonly ProviderEntry[];

export const providerKeySchema = z.enum(providers.map((provider) => provider.key));
export type ProviderKey = z.infer<typeof providerKeySchema>;

interface ModelProviderEntry {
  key: string;
  name: string;
  source: string;
}

/**
 * The model providers, which are `ai_providers` rows with a key in `provider_keys`, and are not connectors.
 * Chapter 22 section 16.1 (D50). A key is changed every 90 days (chapter 24 section 8).
 */
export const modelProviders = [
  { key: 'anthropic', name: 'Anthropic', source: '22 §16.1' },
  { key: 'gemini', name: 'Gemini', source: '22 §16.1' },
] as const satisfies readonly ModelProviderEntry[];

export type ModelProviderKey = (typeof modelProviders)[number]['key'];

/** How every connection's health is kept. Chapter 21 section 16, chapter 19 section 20, chapter 04 section 1. */
export const connectionHealth = {
  check_every_minutes: 60,
  /** Also before the next use after any failure, and on `connection.check`. */
  check_operation: 'connection.check' satisfies MainOperationName,
  /** The credential refused on two tries, this far apart, makes the connection `lost`. */
  lost_after_refusals: 2,
  refusal_retry_minutes: 5,
  degraded_when: ['A capability is refused', 'The quota is over 80%', 'The provider slows us down'],
  degraded_quota_percent: 80,
  unfinished_consent_minutes: 10,
  /** A task to reconnect is queued so long before a known end. */
  lapse_task_days_before: 2,
  /** A renewal the platform can do itself is done with nobody told. */
  platform_check_operation: 'connector.check' satisfies AdminOperationName,
  source: '21 §16, 19 §20, 04 §1, 18b §3.1',
} as const;

interface PacingEntry {
  key: 'account' | 'community' | 'promotional_share' | 'age_and_standing';
  counts: string;
  by_default: string;
  source: string;
}

/**
 * The four limits on promotional placements, checked on every draft and again at release. Chapter 13
 * section 5.5. Under `browser_post` each count is halved, rounded down (section 5.13).
 */
export const pacingLimits = [
  {
    key: 'account',
    counts: 'Promotional placements by one account on one network',
    by_default:
      '1 a day and 3 a week, at least 30 minutes after that account’s last post of any kind (assumed)',
    source: '13 §5.5',
  },
  {
    key: 'community',
    counts: 'Promotional placements in one community, by anyone in the organization',
    by_default: 'The community’s written cap where it has one, otherwise 1 in 14 days (assumed)',
    source: '13 §5.5',
  },
  {
    key: 'promotional_share',
    counts:
      'Of an account’s posts and comments on that network in the last 30 days, the share that are promotional',
    by_default: 'At most 20%. Under 25% on Lobsters. At most 40% for a brand account (assumed)',
    source: '13 §5.5',
  },
  {
    key: 'age_and_standing',
    counts: 'The account’s age against the place’s gate, and its standing',
    by_default:
      'None for a `restricted` account, one under the stated gate, or one under 30 days old where no gate is stated (assumed)',
    source: '13 §5.5',
  },
] as const satisfies readonly PacingEntry[];

interface DatedChangeEntry {
  key: string;
  /** The day, or null where the design gives no day. */
  date: string | null;
  when: string;
  provider: ProviderKey | null;
  change: string;
  platform_does: string;
  source: string;
}

/** The dated changes the planner tracks, in date order. Chapter 04 section 4, chapters 11 §4.5 and 13 §4.4. */
export const datedChanges = [
  {
    key: 'x_replies_closed',
    date: '2026-02-23',
    when: '23 February 2026',
    provider: 'x',
    change: 'X stopped replies through the API unless the other author mentioned or quoted the account',
    platform_does: 'Replies on X are By hand',
    source: '13 §4.4',
  },
  {
    key: 'reddit_new_api_closed',
    date: '2026-10-31',
    when: '31 October 2026',
    provider: 'reddit',
    change: 'Reddit closed requests for new API access',
    platform_does: 'The design uses no Reddit API',
    source: '13 §4.4',
  },
  {
    key: 'reddit_feeds_ended',
    date: '2026-11-13',
    when: '13 November 2026',
    provider: 'reddit',
    change: 'Reddit’s public feeds ended',
    platform_does: 'No feed is relied on for Reddit',
    source: '13 §4.4',
  },
  {
    key: 'cws_v1_new_publishers',
    date: '2026-12-16',
    when: '16 December 2026',
    provider: 'chrome_web_store',
    change: 'New publishers cannot call API version 1',
    platform_does: 'The connector is built on version 2 only',
    source: '11 §4.5',
  },
  {
    key: 'cws_privacy_policy',
    date: null,
    when: 'January 2027',
    provider: 'chrome_web_store',
    change: 'A privacy policy address is needed on every new submission and update',
    platform_does: 'A gate on any Chrome Web Store listing task',
    source: '11 §4.5',
  },
  {
    key: 'reddit_unregistered_apps',
    date: '2027-01-12',
    when: '12 January 2027',
    provider: 'reddit',
    change: 'Unregistered applications lose access to Reddit’s API',
    platform_does:
      'An alert service that relied on one may stop. Its connector’s health is watched from this day',
    source: '13 §4.4',
  },
  {
    key: 'play_memory_visibility',
    date: '2027-02-15',
    when: '15 February 2027',
    provider: 'google_play',
    change: 'Play may count memory use against visibility',
    platform_does: 'The vitals collector adds the measure when Google publishes it',
    source: '11 §4.5',
  },
  {
    key: 'reddit_api_closes',
    date: null,
    when: 'March 2027, no day given',
    provider: 'reddit',
    change: 'Reddit’s public API ends. The alert services are exposed to the same date',
    platform_does:
      'On 1 March the planner re-verifies every Reddit listening route, and the monitor becomes the only one until a service proves itself',
    source: '04 §4, 13 §4.4',
  },
  {
    key: 'mcp_next_revision',
    date: '2027-03-30',
    when: '30 March 2027',
    provider: null,
    change: 'The next MCP revision',
    platform_does:
      'Both servers answer older revisions from the same address, and are tested against it before then',
    source: '04 §4, mockup AdminConnectors',
  },
  {
    key: 'cws_v1_acknowledge',
    date: '2027-04-06',
    when: '6 April 2027',
    provider: 'chrome_web_store',
    change: 'Version 1 calls require acknowledging the API deprecation',
    platform_does:
      'The Auditor looks for version 1 addresses in release scripts and opens a task with this date',
    source: '11 §4.5',
  },
  {
    key: 'appstore_iphone_duo',
    date: null,
    when: 'April 2027',
    provider: 'app_store_connect',
    change: 'App Store submissions need screenshots for the iPhone Duo',
    platform_does: 'The Assets screen marks that screenshot size as missing from now on.',
    source: '11 §4.5',
  },
  {
    key: 'cws_v1_shut_down',
    date: '2027-06-30',
    when: '30 June 2027',
    provider: 'chrome_web_store',
    change: 'Chrome Web Store API version 1 is shut down',
    platform_does: 'The task’s last day. A pull request moves the scripts to version 2',
    source: '04 §4, 11 §4.5',
  },
] as const satisfies readonly DatedChangeEntry[];

const providerByKey = new Map<string, ProviderEntry>(providers.map((entry) => [entry.key, entry]));
const routeByKey = new Map<string, NetworkRouteEntry>(networkRoutes.map((entry) => [entry.key, entry]));

function found<Entry>(entry: Entry | undefined, key: string): Entry {
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

export const provider = (key: ProviderKey): ProviderEntry => found(providerByKey.get(key), key);
/** The services that the platform runs itself: they are checked though no credential is held for them. */
export const ownInstances: readonly ProviderKey[] = providers
  .filter(({ platform_credential }) => platform_credential === 'own_instance')
  .map(({ key }) => key);
export const isOwnInstance = (key: string): boolean => ownInstances.some((own) => own === key);
export const isProviderKey = (key: string): key is ProviderKey => providerByKey.has(key);
export const networkRoute = (key: NetworkRouteKey): NetworkRouteEntry => found(routeByKey.get(key), key);

/** The default route and text tier for posting there, or null where nothing is posted. */
export function postingDefaults(key: ProviderKey): NetworkRouteEntry | null {
  const row = provider(key).posting;
  return row === null ? null : found(routeByKey.get(row), row);
}

export const datedChangesOf = (key: ProviderKey): readonly DatedChangeEntry[] =>
  datedChanges.filter((change) => change.provider === key);
