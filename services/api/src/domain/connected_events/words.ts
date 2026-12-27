/**
 * What a notice says in the app, from the string catalog, in the reader's language and time zone. Chapter 28
 * section 8.3. The values are those that the notifier stored with the notice: names, dates and counts.
 */
import {
  noticeRules,
  unnamedNotices,
  type WordingKeys,
  type WordingPart,
  wordingParts,
} from '@superseo/api-contract/manifest/notices';
import { catalogs, createFormatter, formatMessage, type Locale, type MessageKey } from '@superseo/i18n';
import type { DecisionKind } from '../machines/index.ts';
import type { NoticeRow } from './records.ts';

type Values = Readonly<Record<string, unknown>>;

const textOf = (value: unknown): string | null =>
  typeof value === 'number' ? String(value) : typeof value === 'string' && value !== '' ? value : null;

/** Why a standing approval paused itself: `standing_approvals.trip` (28 section 2.4). */
const trips: Readonly<Record<string, string>> = {
  removed: 'a post that it released was removed',
  account_warning: 'the account got a warning, a restriction or a new challenge at sign-in',
  complaint: 'a reply to something it released was a complaint or hostile',
  mail_health: 'the mailbox it sends from paused itself',
  sent_back: 'three items in a row failed a check or were refused by the second reader',
  fact_changed: 'a fact that its drafts rest on was withdrawn or changed',
  rule_changed: 'the rules of its place were tightened',
  budget: 'its budget is spent',
};

/** What a site asked for: `handoffs.reason` (21 section 14). */
const asks: Readonly<Record<string, string>> = {
  sign_in: 'The page asks a person to sign in.',
  sms_code: 'The page asks for a code sent by SMS.',
  captcha: 'The page asks a person to solve its check.',
  device_approval: 'The page asks for an approval on your device.',
  passkey: 'The page asks for a passkey.',
  code_without_source: 'The page asks for a code that the platform was given no source for.',
  code_refused: 'The page refused two codes and asks for a new one.',
  outside_payload: 'The page asks for something that is not in the approved item.',
};

const sentence = (text: string): string =>
  `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`;

function reasonOf(event: string, params: Values): string {
  switch (event) {
    case 'standing.paused':
      return trips[textOf(params.trip) ?? ''] ?? 'the person who gave it may no longer approve';
    case 'handoff.opened':
      return asks[textOf(params.reason) ?? ''] ?? 'The page asks for a person.';
    case 'webhook.paused_itself':
      return textOf(params.code) ?? textOf(params.response_code) ?? 'nothing within 10 seconds';
    case 'connection.lost':
      return 'The access that was given is no longer accepted.';
    default:
      return sentence(textOf(params.cause) ?? 'its page says why');
  }
}

/** The events whose record is decided without a person when its time passes, unless it was told to wait. */
const decides: ReadonlySet<string> = new Set([
  'plan_item.proposed',
  'campaign.proposed',
  'revision.proposed',
  'lesson.proposed',
]);

/**
 * What the platform chose for a record that nobody decided on: its recommended option, which is one for each
 * kind (28 section 4).
 */
const chosen: Readonly<Record<Exclude<DecisionKind, 'product_profile'>, string>> = {
  plan_item: 'accepted',
  campaign: 'confirmed',
  audience: 'confirmed',
  revision: 'accepted',
  org_lesson: 'applied',
  prompt_set: 'released',
};

function sayDefault(kind: string, name: string): Partial<Record<WordingPart, string>> {
  if (kind === 'product_profile') {
    return {
      subject: `Went on without an answer: ${name}`,
      line: `Nobody answered an open question: ${name}. Drafts are written without its claim.`,
      if_nobody_acts: 'The question stays open, and drafts leave the claim out until somebody answers it.',
    };
  }
  const did = chosen[kind as keyof typeof chosen];
  if (did === undefined) return {};
  return {
    subject: `${did.charAt(0).toUpperCase()}${did.slice(1)} without you: ${name}`,
    line: `${name} was ${did} without you.`,
  };
}

export interface TextFor {
  readonly locale: Locale;
  readonly zone: string;
  readonly organization: string;
  readonly product: string | null;
  /** What the record itself says, where the notice does not hold it. */
  readonly sentence: string | null;
}

export type NoticeText = Record<WordingPart, string>;

const wordingByEvent = new Map<string, WordingKeys>(
  [...noticeRules, ...unnamedNotices].map(({ event, wording }) => [event, wording]),
);

export function noticeText(
  notice: Pick<NoticeRow, 'event' | 'record_kind' | 'params' | 'ends_at'>,
  { locale, zone, organization, product, sentence: said }: TextFor,
): NoticeText {
  const { event } = notice;
  const params = notice.params as Values;
  const wording = wordingByEvent.get(event);
  if (wording === undefined) throw new Error(`No rule tells of ${event}`);
  const format = createFormatter(locale, { timeZone: zone });
  const ends = notice.ends_at ?? textOf(params.until);
  const when = ends === null ? null : event === 'runway.low' ? format.day(ends) : format.dateTime(ends);
  // The notifier names a prompt set by its version alone.
  const name =
    said ??
    (notice.record_kind === 'prompt_set' ? `Version ${textOf(params.name)} of the prompts` : null) ??
    textOf(params.name) ??
    textOf(params.address) ??
    textOf(params.place);
  const values = {
    what: event === 'pause.started' ? organization : (name ?? product ?? organization),
    product: product ?? textOf(params.product) ?? organization,
    who: event.startsWith('thread.') ? (name ?? 'A lead') : (textOf(params.by) ?? 'SuperSEO'),
    when: when ?? '',
    reason: reasonOf(event, params),
    count: 1,
  };
  const say = (part: WordingPart): string => {
    const key = wording[part] as MessageKey;
    return formatMessage(locale, catalogs[locale][key] ?? catalogs.en[key], values);
  };
  const text = Object.fromEntries(wordingParts.map((part) => [part, say(part)])) as NoticeText;
  // A later version of an approved prompt set is the one request that is released without a person (21 section 8).
  if (event === 'approval.requested' && params.decided === 'yes' && when !== null) {
    return {
      ...text,
      if_nobody_acts: `It is released without you ${when}, as a later version of a set that was approved before.`,
    };
  }
  if (event === 'decision.defaulted') return { ...text, ...sayDefault(notice.record_kind, values.what) };
  if (decides.has(event) && when === null) {
    return { ...text, if_nobody_acts: 'It keeps waiting. It is not decided without a person.' };
  }
  return text;
}
