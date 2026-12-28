/**
 * The places of the sample. They are the platform's own rows: where the rulebook of `services/db/seed` has been
 * written, its entries are used as they are, and a test database that has no rulebook gets the few that are named
 * here. Chapter 13 section 3.
 */
import { buildVenue } from '../../builders/venue.ts';
import { type Kit, list } from './kit.ts';

const DAY = 86_400_000;

interface Place {
  readonly name: string;
  readonly url?: string;
  readonly listen?: 'api' | 'browser';
  readonly post?: 'api' | 'pull_request';
  readonly reply?: 'api';
  readonly tier?: 'brief_only' | 'assisted_draft';
  readonly kind?: 'store' | 'review_site' | 'software_directory';
}
const named = <Key extends string>(
  entries: Readonly<Record<Key, readonly [network: string, community: string | null, place: Place]>>,
) => entries;

/** What each entry is when the rulebook does not have it. `[network, community, values]`. */
const places = named({
  linkedin: [
    'linkedin',
    null,
    { name: 'LinkedIn', url: 'https://www.linkedin.com', post: 'api', reply: 'api' },
  ],
  x: ['x', null, { name: 'X', url: 'https://x.com', listen: 'api', post: 'api' }],
  bluesky: [
    'bluesky',
    null,
    {
      name: 'Bluesky',
      url: 'https://bsky.app',
      listen: 'api',
      post: 'api',
      reply: 'api',
      tier: 'assisted_draft',
    },
  ],
  mastodon: [
    'mastodon',
    null,
    {
      name: 'Mastodon',
      url: 'https://joinmastodon.org',
      listen: 'api',
      post: 'api',
      reply: 'api',
      tier: 'assisted_draft',
    },
  ],
  reddit: [
    'reddit',
    null,
    { name: 'Reddit', url: 'https://www.reddit.com', listen: 'browser', tier: 'assisted_draft' },
  ],
  ipad: [
    'reddit',
    'r/ipad',
    { name: 'r/ipad', url: 'https://www.reddit.com/r/ipad/', listen: 'browser', tier: 'assisted_draft' },
  ],
  opensource: [
    'reddit',
    'r/opensource',
    {
      name: 'r/opensource',
      url: 'https://www.reddit.com/r/opensource/',
      listen: 'browser',
      tier: 'brief_only',
    },
  ],
  hacker_news: [
    'hacker_news',
    null,
    { name: 'Hacker News', url: 'https://news.ycombinator.com', listen: 'api', tier: 'brief_only' },
  ],
  show_hn: [
    'hacker_news',
    'show_hn',
    { name: 'Show HN', url: 'https://news.ycombinator.com/show', listen: 'api', tier: 'brief_only' },
  ],
  product_hunt: [
    'product_hunt',
    null,
    { name: 'Product Hunt', url: 'https://www.producthunt.com', listen: 'api', tier: 'assisted_draft' },
  ],
  lobsters: [
    'lobsters',
    null,
    { name: 'Lobsters', url: 'https://lobste.rs', listen: 'api', tier: 'brief_only' },
  ],
  youtube: [
    'youtube',
    null,
    { name: 'YouTube', url: 'https://www.youtube.com', post: 'api', reply: 'api', tier: 'assisted_draft' },
  ],
  dev_to: ['dev_to', null, { name: 'dev.to', url: 'https://dev.to', listen: 'api', post: 'api' }],
  google_play: [
    'google_play',
    null,
    {
      name: 'Google Play',
      url: 'https://play.google.com',
      listen: 'api',
      post: 'api',
      reply: 'api',
      kind: 'store',
    },
  ],
  app_store: [
    'app_store',
    null,
    {
      name: 'App Store',
      url: 'https://apps.apple.com',
      listen: 'api',
      post: 'api',
      reply: 'api',
      kind: 'store',
    },
  ],
  email: ['email', null, { name: 'Email', post: 'api', reply: 'api' }],
  buyers: ['email', 'buyer', { name: 'Email to a buyer', post: 'api', reply: 'api' }],
  editors: [
    'email',
    'editor',
    { name: 'Email to an editor', post: 'api', reply: 'api', tier: 'assisted_draft' },
  ],
  own_site: ['own_site', null, { name: 'Your own site and repository', post: 'pull_request' }],
  g2: ['g2', null, { name: 'G2', url: 'https://www.g2.com', kind: 'review_site' }],
  capterra: ['capterra', null, { name: 'Capterra', url: 'https://www.capterra.com', kind: 'review_site' }],
  saashub: ['saashub', null, { name: 'SaaSHub', url: 'https://www.saashub.com', kind: 'software_directory' }],
  alternativeto: [
    'alternativeto',
    null,
    { name: 'AlternativeTo', url: 'https://alternativeto.net', kind: 'software_directory' },
  ],
  homebrew: [
    'github',
    'Homebrew/homebrew-core',
    { name: 'Homebrew core', url: 'https://github.com/Homebrew/homebrew-core' },
  ],
  github: [
    'github',
    null,
    {
      name: 'GitHub issues and discussions',
      url: 'https://github.com',
      listen: 'api',
      post: 'api',
      reply: 'api',
      tier: 'assisted_draft',
    },
  ],
});

export type PlaceKey = keyof typeof places;
export type Places = Readonly<Record<PlaceKey, string>>;

/** The id of each place, by its key here. */
export async function findPlaces(kit: Kit): Promise<Places> {
  const known = await kit.trx.selectFrom('venues').select(['id', 'network', 'community']).execute();
  const found: Partial<Record<PlaceKey, string>> = {};
  for (const key of Object.keys(places) as PlaceKey[]) {
    const [network, community, given] = places[key];
    const { name, url, listen, post, reply, tier, kind } = given;
    const row = known.find((entry) => entry.network === network && entry.community === community);
    found[key] =
      row?.id ??
      (
        await buildVenue(kit, {
          network,
          community,
          name,
          url: url ?? null,
          hosts: url === undefined ? [] : [new URL(url).hostname],
          listen_route: listen ?? 'none',
          post_route: post ?? 'by_hand',
          reply_route: reply ?? 'by_hand',
          text_tier: tier ?? 'draft_ok',
          tier_reason:
            tier === 'brief_only' ? 'The place wants posts in a person’s own words' : 'No rule against it',
          directory_kind: kind ?? null,
          self_promotion: tier === undefined ? 'welcome' : 'case_by_case',
          disclosure_maker: { required: true, how: 'Say in the text that you make it' },
          rules_source: 'own_page',
          rules: list([
            {
              text: 'Say who you are when you write about something you made.',
              ...(url === undefined ? {} : { source_url: url }),
            },
          ]),
          works_there: 'An answer that solves the question first, and names the product after it.',
          gets_removed: 'A post that is only an advertisement.',
          verify_state: 'verified',
          last_verified_at: kit.at(-20 * DAY),
        })
      ).id;
  }
  return found as Places;
}
