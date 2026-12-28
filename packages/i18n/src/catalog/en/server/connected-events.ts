/**
 * User-facing English fragments used when rendering in-app notices in `services/api/src/domain/connected_events`.
 */
import { type AnyLocale, type Locale, pseudoLocale, sourceLocale } from '../../../locales.ts';
import type { Message } from '../../../message.ts';
import { pseudoMessage } from '../../../pseudo.ts';
import { formatMessage } from '../../../translate.ts';

export const connectedEventsEn = {
  'connected_events.trip.removed': 'a post that it released was removed',
  'connected_events.trip.account_warning':
    'the account got a warning, a restriction or a new challenge at sign-in',
  'connected_events.trip.complaint': 'a reply to something it released was a complaint or hostile',
  'connected_events.trip.mail_health': 'the mailbox it sends from paused itself',
  'connected_events.trip.sent_back':
    'three items in a row failed a check or were refused by the second reader',
  'connected_events.trip.fact_changed': 'a fact that its drafts rest on was withdrawn or changed',
  'connected_events.trip.rule_changed': 'the rules of its place were tightened',
  'connected_events.trip.budget': 'its budget is spent',
  'connected_events.trip.other': 'the person who gave it may no longer approve',

  'connected_events.ask.sign_in': 'The page asks a person to sign in.',
  'connected_events.ask.sms_code': 'The page asks for a code sent by SMS.',
  'connected_events.ask.captcha': 'The page asks a person to solve its check.',
  'connected_events.ask.device_approval': 'The page asks for an approval on your device.',
  'connected_events.ask.passkey': 'The page asks for a passkey.',
  'connected_events.ask.code_without_source':
    'The page asks for a code that the platform was given no source for.',
  'connected_events.ask.code_refused': 'The page refused two codes and asks for a new one.',
  'connected_events.ask.outside_payload': 'The page asks for something that is not in the approved item.',
  'connected_events.ask.other': 'The page asks for a person.',

  'connected_events.reason.webhook_timeout': 'nothing within 10 seconds',
  'connected_events.reason.connection_lost': 'The access that was given is no longer accepted.',
  'connected_events.reason.default': 'Its page says why.',

  'connected_events.default.product_profile.subject': 'Went on without an answer: {name}',
  'connected_events.default.product_profile.line':
    'Nobody answered an open question: {name}. Drafts are written without its claim.',
  'connected_events.default.product_profile.if_nobody_acts':
    'The question stays open, and drafts leave the claim out until somebody answers it.',

  'connected_events.default.plan_item.subject': 'Accepted without you: {name}',
  'connected_events.default.plan_item.line': '{name} was accepted without you.',
  'connected_events.default.campaign.subject': 'Confirmed without you: {name}',
  'connected_events.default.campaign.line': '{name} was confirmed without you.',
  'connected_events.default.audience.subject': 'Confirmed without you: {name}',
  'connected_events.default.audience.line': '{name} was confirmed without you.',
  'connected_events.default.revision.subject': 'Accepted without you: {name}',
  'connected_events.default.revision.line': '{name} was accepted without you.',
  'connected_events.default.org_lesson.subject': 'Applied without you: {name}',
  'connected_events.default.org_lesson.line': '{name} was applied without you.',
  'connected_events.default.prompt_set.subject': 'Released without you: {name}',
  'connected_events.default.prompt_set.line': '{name} was released without you.',

  'connected_events.prompt_set_name': 'Version {version} of the prompts',
  'connected_events.who.lead': 'A lead',
  'connected_events.approval.released_later':
    'It is released without you {when}, as a later version of a set that was approved before.',
  'connected_events.decides.waits': 'It keeps waiting. It is not decided without a person.',
} as const satisfies Record<string, Message>;

export type ConnectedEventsKey = keyof typeof connectedEventsEn;
export type ConnectedEventsCatalog = Readonly<Record<ConnectedEventsKey, Message>>;

export const connectedEventsCatalogs: Readonly<Record<Locale, ConnectedEventsCatalog>> = {
  en: connectedEventsEn,
};

export function formatConnectedEventsMessage(
  locale: AnyLocale,
  key: ConnectedEventsKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const catalog = connectedEventsCatalogs[sourceLocale(locale)] ?? connectedEventsEn;
  const message = catalog[key];
  return formatMessage(locale, locale === pseudoLocale.key ? pseudoMessage(message) : message, values);
}
