/** The texts of the cases, each a small change to one of these. Tuesday 12 January 2027, 09:00 UTC. */
import type { ModelErrorKind } from '@superseo/api-contract/ports';
import type { CheckInput, FactInput, OtherText, PlacementInput, VenueInput } from '../src/input.ts';

type Plain = string | number | boolean | null | undefined | Date | readonly unknown[];
export type Patch<T> = T extends Plain
  ? T
  : string extends keyof T
    ? { readonly [name: string]: unknown }
    : { readonly [Key in keyof T]?: Patch<T[Key]> };

/** One text of a check. */
export interface Case {
  readonly name: string;
  readonly input: CheckInput;
  /** What the model answers, for a check that asks one, or how it fails. */
  readonly answer?: unknown;
  readonly fails_with?: ModelErrorKind;
  /** The words the flag must point at. */
  readonly words?: string;
}

/** What a rule needs: a text that raises it, and one close to it that passes the whole check. */
export interface CasesOfRule {
  readonly triggers: readonly [Case, ...Case[]];
  readonly passes: readonly [Case, ...Case[]];
}

const isPart = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

function merge(base: unknown, patch: unknown): unknown {
  if (!isPart(base) || !isPart(patch)) return patch;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch))
    merged[key] = key in base ? merge(base[key], value) : value;
  return merged;
}

export const change = <T>(base: T, patch: Patch<T>): T => merge(base, patch) as T;

export const now = new Date('2027-01-12T09:00:00.000Z');
const minute = 60_000;
export const ago = (days: number, minutes = 0): Date =>
  new Date(now.getTime() - days * 86_400_000 - minutes * minute);
/** The same id for the same small number, so that a case reads. */
export const id = (number: number): string => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

export const fact = (number: number, statement: string, more: Partial<FactInput> = {}): FactInput => ({
  id: id(number),
  product_id: id(1),
  statement,
  state: 'confirmed',
  is_public: true,
  valid_until: null,
  source: 'https://codonic.example/pad',
  ...more,
});

export const facts = [
  fact(11, 'Pad shows your notes beside the page of a PDF.'),
  fact(12, 'Pad costs $4.99 a month.'),
  fact(13, 'Pad 2.1 came out on 5 March 2026.'),
  fact(14, 'Pad is used by 40 design studios.'),
] as const;

export const cites = (...numbers: number[]) =>
  numbers.map((number) => ({ claim: `fact ${number}`, fact_id: id(number), lead_fact_id: null }));

const place: VenueInput = {
  id: id(2),
  network: 'reddit',
  community: 'ipad',
  name: 'r/ipad',
  hosts: ['reddit.com'],
  text_tier: 'draft_ok',
  verify_state: 'verified',
  version: 3,
  post_route: 'by_hand',
  reply_route: 'by_hand',
  self_promotion: 'case_by_case',
  disclosure_maker: { required: true, how: 'Say it in the first lines.' },
  disclosure_ai: null,
  pacing: {},
  account_gates: {},
  rules: ['Be kind.'],
  fields: {},
  tags: [],
  title_form: null,
  links_max: null,
  language: 'en',
};

/** An original post in a community, by an old account with much other activity. It passes every check. */
export const post: CheckInput = {
  now,
  surface: 'post',
  draft: {
    id: id(3),
    kind: 'text',
    route: 'by_hand',
    text_kind: 'post',
    title: 'Notes beside a PDF',
    language: 'en',
    is_reply: false,
    in_own_thread: false,
    is_launch: false,
    tags: [],
    link: null,
  },
  version: {
    id: id(4),
    body: 'I make Pad, a reader for the iPad. It shows your notes beside the page of a PDF. What do you use to read long papers?',
    fields: null,
    change_set: null,
    language: 'en',
    has_disclosure: true,
    cited: cites(11, 12, 13, 14),
    author: 'platform_agent',
    author_provider: 'anthropic',
    assets: [],
  },
  earlier: [],
  product: { id: id(1), name: 'Pad' },
  product_hosts: ['codonic.example'],
  product_urls: ['https://apps.apple.com/app/id123', 'https://github.com/codonic/pad'],
  minted_hosts: ['go.codonic.example'],
  minted_urls: [],
  venue: place,
  override: { text_tier: null, route: null, pacing: null, autopost: false },
  account: {
    id: id(5),
    handle: 'dana_builds',
    created_on: '2021-04-02',
    karma: 4200,
    community_karma: 300,
    standing: 'good',
    is_brand_account: false,
    activity: { days: 30, posts: 60, promotional: 2, read_at: ago(0, 60) },
    promotional_share: null,
    last_post_at: ago(2),
    stopped: null,
  },
  facts,
  lead_facts: [],
  never_say: [],
  names: {
    own: ['Pad', 'Codonic'],
    may_name: ['GoodNotes'],
    known: [
      { name: 'Pad', aliases: [], is_ours: true, is_competitor: false },
      { name: 'GoodNotes', aliases: ['Good Notes'], is_ours: false, is_competitor: true },
      { name: 'Inkwell', aliases: [], is_ours: false, is_competitor: true },
    ],
  },
  trademarks: [
    { mark: 'iPad', spelling: 'iPad', not_in: [] },
    {
      mark: 'Apple',
      spelling: 'Apple',
      not_in: ['the name of a store listing', 'the keyword field of a store'],
    },
  ],
  customers: [
    { lead_id: id(61), name: 'Studio Nord', permission: 'none' },
    { lead_id: id(62), name: 'Atelier Blau', permission: 'named_in_mail' },
    { lead_id: id(63), name: 'Harbor Lane', permission: 'case_study' },
  ],
  placements: [],
  others: [],
  mail: null,
  store: null,
  site: null,
  embedding: null,
  unreadable: {},
};

/** A change to the App Store listing. */
export const listing: CheckInput = change(post, {
  surface: 'store',
  draft: { route: 'api', text_kind: 'listing', title: '' },
  version: {
    body: null,
    fields: {
      name: 'Pad: PDF Reader',
      subtitle: 'Notes beside every page',
      description: 'Pad shows your notes beside the page of a PDF. Read a paper and write next to it.',
      keywords: 'annotate,highlight,study,papers',
    },
  },
  venue: {
    id: id(21),
    network: 'app_store',
    community: null,
    name: 'App Store',
    hosts: ['apps.apple.com'],
    post_route: 'api',
    reply_route: 'api',
    self_promotion: 'welcome',
    disclosure_maker: null,
    rules: [],
  },
  account: null,
  store: { store: 'app_store', category: 'Productivity', review: null, last_change_at: [] },
});

export const playListing: CheckInput = change(listing, {
  version: {
    fields: {
      name: 'Pad: PDF Reader',
      short_description: 'Write notes beside every page you read',
      full_description:
        'Pad shows your notes next to the page of a PDF. Open a paper, mark a line and write.',
      keywords: undefined,
      subtitle: undefined,
      description: undefined,
    },
  },
  venue: { network: 'google_play', name: 'Google Play', hosts: ['play.google.com'] },
  store: { store: 'google_play' },
});

/** An answer to a review on Google Play. */
export const reviewReply: CheckInput = change(playListing, {
  surface: 'store_reply',
  draft: { text_kind: 'review_reply', is_reply: true },
  version: {
    body: 'Thank you for telling us. The page jumps when you turn the tablet. We will fix it in the next version.',
    fields: null,
  },
  store: { review: { id: id(71), posted_at: ago(2), text: 'The page jumps when I turn it.' } },
});

const page = (words: string): string =>
  `<html lang="en"><body><h1>Read PDFs on the iPad</h1><p>${words}</p></body></html>`;

/** One new page of the product's own site, as a pull request. */
export const site: CheckInput = change(post, {
  surface: 'site',
  draft: { route: 'pull_request', text_kind: 'page', title: 'A page on reading PDFs' },
  version: {
    body: null,
    change_set: [
      {
        path: 'src/pages/read-pdf.html',
        before: null,
        after: page('You open a paper and write your notes beside it, and they stay with the page you read.'),
      },
    ],
  },
  venue: {
    id: id(22),
    network: 'own_site',
    community: null,
    name: 'codonic.example',
    hosts: ['codonic.example'],
    post_route: 'pull_request',
    reply_route: 'none',
    self_promotion: 'welcome',
    disclosure_maker: null,
    rules: [],
  },
  account: null,
  site: {
    pr_paths: ['src/pages', 'public'],
    repository: 'codonic/site',
    open_pull_requests: 0,
    page_sets: [],
    tool_results: {},
  },
});

export const pageOf = (path: string, words: string, more: Record<string, unknown> = {}) => ({
  path,
  before: null,
  after: page(words),
  ...more,
});
export const htmlOf = page;

export const optOut = 'Reply "no" and I will not write again.';

/** The first message of a sequence to one buyer. */
export const mail: CheckInput = change(post, {
  surface: 'mail',
  draft: { route: 'api', text_kind: 'message', title: 'Notes for your reading group' },
  version: {
    body: `Hi Maya,\n\nI am Dana from Codonic, and we make Pad. Your page says that your team reads papers together. Pad shows notes beside each page. Would a short look help you?\n\nDana\n\n${optOut}`,
    cited: [...cites(11), { claim: 'your team reads papers together', fact_id: null, lead_fact_id: id(81) }],
  },
  lead_facts: [{ id: id(81), lead_id: id(82), claim: 'The team reads papers together', is_removed: false }],
  venue: {
    id: id(23),
    network: 'email',
    community: 'buyer',
    name: 'Mail to a buyer',
    hosts: [],
    post_route: 'api',
    reply_route: 'api',
    self_promotion: null,
    rules: [],
  },
  account: null,
  mail: {
    kind: 'step',
    position: 1,
    wait_days: 0,
    subject: 'Notes for your reading group',
    sender_name: 'Dana Reyes',
    org_name: 'Codonic',
    lead: { id: id(82), name: 'Lumen Lab', kind: 'buyer', editor_type: null },
    person: {
      id: id(83),
      name: 'Maya Lind',
      email: 'maya@lumen.example',
      last_written_at: null,
      active_sequence: null,
      other_mailbox: null,
    },
    others_at_lead: [],
    opt_out_line: optOut,
    attachments: 0,
    mailbox: { cap_today: 20, planned_today: 3 },
    variable_lines: [],
  },
});

/** A promotional post of the same account, so many days ago. */
export const placed = (days: number, more: Partial<PlacementInput> = {}): PlacementInput => ({
  id: id(900 + Math.round(days * 10)),
  account_id: id(5),
  network: 'reddit',
  venue_id: id(24),
  venue_name: 'r/productivity',
  posted_at: ago(days),
  is_promotional: true,
  is_reply_in_own_thread: false,
  route: 'by_hand',
  has_link: false,
  ...more,
});

export const other = (text: string, more: Partial<OtherText> = {}): OtherText => ({
  kind: 'placement',
  id: id(31),
  text,
  venue_id: id(24),
  place: 'r/productivity',
  at: ago(5),
  embedding: null,
  ...more,
});

/** A case, from its name and what it changes. */
export const text = (
  name: string,
  base: CheckInput,
  patch: Patch<CheckInput> = {},
  more: Omit<Case, 'name' | 'input'> = {},
): Case => ({ name, input: change<CheckInput>(base, patch), ...more });
export const body = (name: string, words: string, more: Omit<Case, 'name' | 'input'> = {}): Case =>
  text(name, post, { version: { body: words } }, more);
