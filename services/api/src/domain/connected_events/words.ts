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
import {
  type AnyLocale,
  type ConnectedEventsKey,
  catalogs,
  createFormatter,
  formatConnectedEventsMessage,
  formatMessage,
  type MessageKey,
  pseudoLocale,
  pseudoMessage,
  sourceLocale,
} from '@superseo/i18n';
import type { DecisionKind } from '../machines/index.ts';
import type { NoticeRow } from './records.ts';

type Values = Readonly<Record<string, unknown>>;

const textOf = (value: unknown): string | null =>
  typeof value === 'number' ? String(value) : typeof value === 'string' && value !== '' ? value : null;

/** Why a standing approval paused itself: `standing_approvals.trip` (28 section 2.4). */
const tripKeys: Readonly<Record<string, ConnectedEventsKey>> = {
  removed: 'connected_events.trip.removed',
  account_warning: 'connected_events.trip.account_warning',
  complaint: 'connected_events.trip.complaint',
  mail_health: 'connected_events.trip.mail_health',
  sent_back: 'connected_events.trip.sent_back',
  fact_changed: 'connected_events.trip.fact_changed',
  rule_changed: 'connected_events.trip.rule_changed',
  budget: 'connected_events.trip.budget',
};

/** What a site asked for: `handoffs.reason` (21 section 14). */
const askKeys: Readonly<Record<string, ConnectedEventsKey>> = {
  sign_in: 'connected_events.ask.sign_in',
  sms_code: 'connected_events.ask.sms_code',
  captcha: 'connected_events.ask.captcha',
  device_approval: 'connected_events.ask.device_approval',
  passkey: 'connected_events.ask.passkey',
  code_without_source: 'connected_events.ask.code_without_source',
  code_refused: 'connected_events.ask.code_refused',
  outside_payload: 'connected_events.ask.outside_payload',
};

const sentence = (text: string): string =>
  `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`;

function reasonOf(locale: AnyLocale, event: string, params: Values): string {
  switch (event) {
    case 'standing.paused': {
      const key = tripKeys[textOf(params.trip) ?? ''] ?? 'connected_events.trip.other';
      return formatConnectedEventsMessage(locale, key);
    }
    case 'handoff.opened': {
      const key = askKeys[textOf(params.reason) ?? ''] ?? 'connected_events.ask.other';
      return formatConnectedEventsMessage(locale, key);
    }
    case 'webhook.paused_itself':
      return (
        textOf(params.code) ??
        textOf(params.response_code) ??
        formatConnectedEventsMessage(locale, 'connected_events.reason.webhook_timeout')
      );
    case 'connection.lost':
      return formatConnectedEventsMessage(locale, 'connected_events.reason.connection_lost');
    default: {
      const cause = textOf(params.cause);
      return cause === null
        ? formatConnectedEventsMessage(locale, 'connected_events.reason.default')
        : sentence(cause);
    }
  }
}

/** The events whose record is decided without a person when its time passes, unless it was told to wait. */
const decides: ReadonlySet<string> = new Set([
  'plan_item.proposed',
  'campaign.proposed',
  'revision.proposed',
  'lesson.proposed',
]);

const defaultKinds = new Set<Exclude<DecisionKind, 'product_profile'>>([
  'plan_item',
  'campaign',
  'audience',
  'revision',
  'org_lesson',
  'prompt_set',
]);

function sayDefault(locale: AnyLocale, kind: string, name: string): Partial<Record<WordingPart, string>> {
  if (kind === 'product_profile') {
    return {
      subject: formatConnectedEventsMessage(locale, 'connected_events.default.product_profile.subject', {
        name,
      }),
      line: formatConnectedEventsMessage(locale, 'connected_events.default.product_profile.line', { name }),
      if_nobody_acts: formatConnectedEventsMessage(
        locale,
        'connected_events.default.product_profile.if_nobody_acts',
      ),
    };
  }
  if (!defaultKinds.has(kind as Exclude<DecisionKind, 'product_profile'>)) return {};
  const typed = kind as Exclude<DecisionKind, 'product_profile'>;
  return {
    subject: formatConnectedEventsMessage(locale, `connected_events.default.${typed}.subject`, { name }),
    line: formatConnectedEventsMessage(locale, `connected_events.default.${typed}.line`, { name }),
  };
}

export interface TextFor {
  readonly locale: AnyLocale;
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
    (notice.record_kind === 'prompt_set'
      ? formatConnectedEventsMessage(locale, 'connected_events.prompt_set_name', {
          version: textOf(params.name) ?? '',
        })
      : null) ??
    textOf(params.name) ??
    textOf(params.address) ??
    textOf(params.place);
  const values = {
    what: event === 'pause.started' ? organization : (name ?? product ?? organization),
    product: product ?? textOf(params.product) ?? organization,
    who: event.startsWith('thread.')
      ? (name ?? formatConnectedEventsMessage(locale, 'connected_events.who.lead'))
      : (textOf(params.by) ?? 'SuperSEO'),
    when: when ?? '',
    reason: reasonOf(locale, event, params),
    count: 1,
  };
  const say = (part: WordingPart): string => {
    const key = wording[part] as MessageKey;
    const message = catalogs[sourceLocale(locale)][key] ?? catalogs.en[key];
    return formatMessage(locale, locale === pseudoLocale.key ? pseudoMessage(message) : message, values);
  };
  const text = Object.fromEntries(wordingParts.map((part) => [part, say(part)])) as NoticeText;
  // A later version of an approved prompt set is the one request that is released without a person (21 section 8).
  if (event === 'approval.requested' && params.decided === 'yes' && when !== null) {
    return {
      ...text,
      if_nobody_acts: formatConnectedEventsMessage(locale, 'connected_events.approval.released_later', {
        when,
      }),
    };
  }
  if (event === 'decision.defaulted')
    return { ...text, ...sayDefault(locale, notice.record_kind, values.what) };
  if (decides.has(event) && when === null) {
    return {
      ...text,
      if_nobody_acts: formatConnectedEventsMessage(locale, 'connected_events.decides.waits'),
    };
  }
  return text;
}
