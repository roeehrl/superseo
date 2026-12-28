/** What the checks read: everything of the database that they need, so that each check is a plain function. */
import {
  type GuardrailCheckKey,
  type PostingRoute,
  storeListingRules,
  type TextTier,
} from '@superseo/api-contract/manifest/guardrails';
import type { Trademark } from '@superseo/api-contract/ops';
import type { ChangedFile, Pacing } from './shapes.ts';
import { hostOf, isUnder, linksOf, sameAddress } from './text/links.ts';
import { visibleText } from './text/markup.ts';

/** Where the text goes, which decides whose rules hold for it. */
export type Surface = 'post' | 'store' | 'store_reply' | 'site' | 'mail';

export type AuthorKind = 'person' | 'person_agent' | 'platform_agent';

export interface FactInput {
  readonly id: string;
  readonly product_id: string | null;
  readonly statement: string;
  readonly state: 'proposed' | 'confirmed' | 'rejected' | 'retired';
  readonly is_public: boolean;
  /** The last day it holds. */
  readonly valid_until: string | null;
  /** Where it was read: an address, a place or a source. A proof needs one. */
  readonly source: string | null;
}

export interface NeverSayInput {
  readonly id: string;
  readonly kind: 'phrase' | 'pattern' | 'topic' | 'name' | 'claim';
  readonly value: string;
  readonly added_by: string | null;
  readonly added_at: Date | null;
}

export interface NamedProductInput {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly is_ours: boolean;
  readonly is_competitor: boolean;
}

export interface VenueInput {
  readonly id: string;
  readonly network: string;
  readonly community: string | null;
  readonly name: string;
  readonly hosts: readonly string[];
  readonly text_tier: TextTier;
  /** The tier on the organization's own channel there, where the network has one of its own (13 section 5.3). */
  readonly own_channel_tier?: TextTier | null;
  readonly verify_state: 'verified' | 'due' | 'unverified';
  readonly version: number;
  readonly post_route: PostingRoute;
  readonly reply_route: PostingRoute;
  readonly self_promotion: 'welcome' | 'case_by_case' | 'limited' | 'banned' | null;
  readonly disclosure_maker: { required: boolean; how?: string; phrases?: string[] } | null;
  readonly disclosure_ai: { required: boolean; how?: string; phrases?: string[] } | null;
  readonly pacing: Pacing;
  readonly account_gates: {
    age_days?: number | 'unknown';
    karma?: number | 'unknown';
    community_karma?: number | 'unknown';
    note?: string;
  };
  readonly rules: readonly string[];
  readonly fields: Readonly<
    Record<
      string,
      {
        label?: string;
        characters_least?: number;
        characters_most?: number;
        count_most?: number;
        words_most?: number;
        sentences_most?: number;
        rules?: string[];
      }
    >
  >;
  readonly tags: readonly string[];
  readonly title_form: string | null;
  readonly links_max: number | null;
  readonly language: string | null;
}

/** The organization's own part, already read from the community's entry and then from the network's. */
export interface OverrideInput {
  readonly text_tier: TextTier | null;
  /** The route that an admin set for this action (`settings.route_override_set`). */
  readonly route: PostingRoute | null;
  readonly pacing: Pacing | null;
  /** "Let the platform post here as me" is on for this place and this account. */
  readonly autopost: boolean;
}

export interface AccountInput {
  readonly id: string;
  readonly handle: string;
  /** The day the account was made there. */
  readonly created_on: string | null;
  readonly karma: number | null;
  readonly community_karma: number | null;
  readonly standing: 'good' | 'new' | 'limited' | 'restricted' | 'unknown';
  readonly is_brand_account: boolean;
  /** Counts of its posts and comments in the last days, or null where they cannot be read. */
  readonly activity: { days: number; posts: number; promotional: number; read_at: Date | null } | null;
  /** The share as the Listener stored it, 0 to 1, where only that is known. */
  readonly promotional_share: number | null;
  readonly last_post_at: Date | null;
  /** A removal or a warning after which no person has decided yet. */
  readonly stopped: { at: Date; why: string } | null;
}

export interface PlacementInput {
  readonly id: string;
  readonly account_id: string | null;
  readonly network: string;
  readonly venue_id: string;
  readonly venue_name: string;
  readonly posted_at: Date;
  readonly is_promotional: boolean;
  readonly is_reply_in_own_thread: boolean;
  readonly route: string;
  readonly has_link: boolean;
}

/** Another text of the organization that this one may repeat. */
export interface OtherText {
  readonly kind: 'draft' | 'placement' | 'message';
  readonly id: string;
  readonly text: string;
  readonly venue_id: string | null;
  /** "r/ipad", or the address of the person for a message. */
  readonly place: string;
  readonly at: Date;
  /** The vector of this text and the model that made it. */
  readonly embedding: { model: string; vector: readonly number[] } | null;
  /** It answers another conversation of the same place. */
  readonly review_id?: string | null;
}

export interface AssetInput {
  readonly id: string;
  readonly kind: string;
  readonly demo_check: 'unchecked' | 'pass' | 'fail';
  /** What the demo-data check read in it. Null: nothing was read. */
  readonly words: string | null;
  readonly store: string | null;
}

export interface PersonWrittenTo {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly last_written_at: Date | null;
  /** Another sequence in which this person is scheduled, waiting or held. */
  readonly active_sequence: string | null;
  /** The address of another mailbox of the organization that wrote to this person before: it is one, ever. */
  readonly other_mailbox: string | null;
}

export interface MailInput {
  /** `answer`: to someone who wrote to us. It is counted and never held back. */
  readonly kind: 'step' | 'note' | 'answer';
  /** 1 for a first message. */
  readonly position: number;
  /** For a step of a sequence: the days it waits after the one before it. */
  readonly wait_days: number | null;
  readonly subject: string | null;
  readonly sender_name: string;
  readonly org_name: string;
  readonly lead: {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly editor_type: string | null;
  } | null;
  readonly person: PersonWrittenTo | null;
  /** Other people at this lead that were written to or are in a sequence. */
  readonly others_at_lead: readonly { id: string; name: string }[];
  readonly opt_out_line: string | null;
  /**
   * The link of this one address that the platform puts behind the line. It is no link of the text and promotes
   * nothing, so no check reads it.
   */
  readonly opt_out_link: string | null;
  readonly attachments: number;
  readonly mailbox: { readonly cap_today: number; readonly planned_today: number } | null;
  /** Other lines of the same sequence, each with the person and the fact it rests on. */
  readonly variable_lines: readonly VariableLine[];
}

export interface VariableLine {
  readonly person: string;
  readonly line: string;
  readonly lead_fact_id: string | null;
  /** The claim of that fact, so that the same fact true of both is known. */
  readonly claim: string | null;
}

export interface StoreInput {
  readonly store: string;
  readonly category: string | null;
  /** For a reply: the review, and what was answered to others. */
  readonly review: { id: string; posted_at: Date; text: string } | null;
  readonly last_change_at: readonly Date[];
}

export interface SiteInput {
  readonly pr_paths: readonly string[];
  readonly repository: string | null;
  readonly open_pull_requests: number;
  /** The sets that the pages of the change belong to. */
  readonly page_sets: readonly { id: string; dataset_source: string }[];
  /** What the Auditor found when it used a tool page once: by the path of its file. */
  readonly tool_results: Readonly<
    Record<string, 'pass' | 'fail' | 'warn' | 'not_applicable' | 'could_not_check'>
  >;
}

export interface CheckInput {
  readonly now: Date;
  readonly surface: Surface;
  readonly draft: {
    readonly id: string | null;
    readonly kind: 'text' | 'brief';
    readonly route: PostingRoute | null;
    readonly text_kind: string | null;
    readonly title: string;
    readonly language: string | null;
    /** An answer in a conversation, not an original post. */
    readonly is_reply: boolean;
    /** An answer in the thread under the organization's own placement. */
    readonly in_own_thread: boolean;
    /** An answer in a thread that began on this account's own feed (13 section 5.3). */
    readonly in_own_channel_thread?: boolean;
    /** One of the posts of a launch (13 section 5.11). */
    readonly is_launch: boolean;
    /** The tags or flair that go with the post. */
    readonly tags: readonly string[];
    /** The one tagged link that the platform minted for it. */
    readonly link: { url: string; destination: string } | null;
  };
  readonly version: {
    readonly id: string | null;
    readonly body: string | null;
    readonly fields: Readonly<Record<string, unknown>> | null;
    readonly change_set: readonly ChangedFile[] | null;
    readonly language: string | null;
    readonly has_disclosure: boolean | null;
    readonly cited: readonly { claim: string; fact_id: string | null; lead_fact_id: string | null }[];
    readonly author: AuthorKind;
    readonly author_provider: string | null;
    /** The provider of the line written for one person, when it was another's. */
    readonly line_provider?: string | null;
    /** A record with no place for fact ids, such as a step of a sequence: its claims are read against the sheet. */
    readonly cites_no_facts?: boolean;
    readonly assets: readonly AssetInput[];
  };
  /** Every other version of the draft with its author. */
  readonly earlier: readonly {
    version: number;
    author: AuthorKind;
    text: string;
    /** The part of this text that was written over it. Left out: the whole. */
    over?: string;
  }[];
  readonly product: { readonly id: string; readonly name: string };
  readonly product_hosts: readonly string[];
  /** Its pages on a host that others share: its store listings and its repositories. */
  readonly product_urls: readonly string[];
  /** Hosts of the links that the platform mints. */
  readonly minted_hosts: readonly string[];
  readonly minted_urls: readonly string[];
  readonly venue: VenueInput;
  readonly override: OverrideInput;
  readonly account: AccountInput | null;
  /** Every fact of the organization and the product that is confirmed, and every one the text cites. */
  readonly facts: readonly FactInput[];
  readonly lead_facts: readonly { id: string; lead_id: string; claim: string; is_removed: boolean }[];
  readonly never_say: readonly NeverSayInput[];
  readonly names: {
    readonly own: readonly string[];
    readonly may_name: readonly string[];
    readonly known: readonly NamedProductInput[];
  };
  readonly trademarks: readonly Trademark[];
  readonly customers: readonly {
    readonly lead_id: string;
    readonly name: string;
    readonly permission: 'none' | 'named_in_mail' | 'logo' | 'case_study';
  }[];
  readonly placements: readonly PlacementInput[];
  readonly others: readonly OtherText[];
  readonly mail: MailInput | null;
  readonly store: StoreInput | null;
  readonly site: SiteInput | null;
  /** This text's own vector. Null: none could be made, and word overlap decides alone. */
  readonly embedding: { model: string; vector: readonly number[] } | null;
  /** The checks that a record they need could not be read for, each with why. They could not run. */
  readonly unreadable: Readonly<Partial<Record<GuardrailCheckKey, string>>>;
}

export interface TextPart {
  /** `body`, `title`, the name of a field, or the path of a file. */
  readonly field: string;
  readonly text: string;
}

const isMarkupPath = (path: string): boolean =>
  /\.(?:html?|mdx?|astro|vue|svelte|jsx|tsx|liquid|njk|erb)$/i.test(path);
export const isPage = (file: ChangedFile): boolean => file.after !== null && isMarkupPath(file.path);

/** The lines of a file that this change adds, so that a page is not judged for what stood there before. */
export function addedText(file: ChangedFile): string {
  if (file.after === null) return '';
  const read = (text: string) => (isMarkupPath(file.path) ? visibleText(text) : text);
  if (file.before === null) return read(file.after);
  const before = new Set(
    read(file.before)
      .split('\n')
      .map((line) => line.trim()),
  );
  return read(file.after)
    .split('\n')
    .filter((line) => !before.has(line.trim()))
    .join('\n');
}

/** Fields of a listing that hold files and no words. */
const fileFields = new Set<string>(
  storeListingRules.flatMap(({ fields }) =>
    fields.filter((one) => 'count_most' in one).map(({ field }) => field),
  ),
);

export const withoutOptOut = (body: string, mail: Pick<MailInput, 'opt_out_link'> | null): string =>
  mail?.opt_out_link == null ? body : body.replaceAll(mail.opt_out_link, '').trimEnd();

/** Every text that would go out, each with the field it stands in. */
export function partsOf(input: Pick<CheckInput, 'version' | 'draft' | 'mail'>): TextPart[] {
  const { version, draft, mail } = input;
  const parts: TextPart[] = [];
  const title = mail === null ? draft.title : (mail.subject ?? '');
  // The title of a change to a site is the title of the pull request, which goes out as well.
  if (title !== '') parts.push({ field: 'title', text: title });
  const body = withoutOptOut(version.body ?? '', mail);
  if (body !== '') parts.push({ field: 'body', text: body });
  for (const [field, value] of Object.entries(version.fields ?? {})) {
    if (typeof value === 'string' && value !== '') parts.push({ field, text: value });
    else if (Array.isArray(value) && !fileFields.has(field)) {
      const words = value.filter((one) => typeof one === 'string');
      if (words.length > 0) parts.push({ field, text: words.join('\n') });
    }
  }
  for (const file of version.change_set ?? []) {
    const text = addedText(file);
    if (text.trim() !== '') parts.push({ field: file.path, text });
  }
  return parts;
}

export const wholeText = (input: Pick<CheckInput, 'version' | 'draft' | 'mail'>): string =>
  partsOf(input)
    .map(({ text }) => text)
    .join('\n');

/** The words of the organization's own products, longest first. */
export const ownNames = (input: Pick<CheckInput, 'names' | 'product'>): string[] =>
  [
    ...new Set([
      input.product.name,
      ...input.names.own,
      ...input.names.known
        .filter(({ is_ours }) => is_ours)
        .flatMap(({ name, aliases }) => [name, ...aliases]),
    ]),
  ].sort((a, b) => b.length - a.length);

/** Every web address of the text, with those of the markup's own attributes. */
export const linksIn = (input: Pick<CheckInput, 'version' | 'draft' | 'mail'>) => [
  ...partsOf(input).flatMap(({ field, text }) => linksOf(text).map((link) => ({ ...link, field }))),
];

const within = (url: string, page: string): boolean => {
  const [one, held] = [URL.parse(url), URL.parse(page)];
  if (one === null || held === null || one.host.replace(/^www\./, '') !== held.host.replace(/^www\./, ''))
    return false;
  const [path, root] = [one.pathname.toLowerCase(), held.pathname.toLowerCase().replace(/\/+$/, '')];
  return path === root || path.startsWith(`${root}/`);
};

/** Whether an address is the product's own, or one that the platform minted. */
export function isOwnLink(
  input: Pick<CheckInput, 'product_hosts' | 'product_urls' | 'minted_hosts' | 'minted_urls'>,
  url: string,
): boolean {
  const host = hostOf(url);
  return (
    host !== null &&
    (isUnder(host, [...input.product_hosts, ...input.minted_hosts]) ||
      input.product_urls.some((page) => within(url, page)) ||
      input.minted_urls.some((one) => sameAddress(one, url)))
  );
}
