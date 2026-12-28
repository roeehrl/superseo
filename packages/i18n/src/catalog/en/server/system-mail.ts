/**
 * The English templates for platform auth and invitation emails (sign-in link, member invitation,
 * customer invitation, staff invitation). Formatted through `@superseo/i18n` in the caller/recipient locale.
 */
import { type AnyLocale, type Locale, pseudoLocale, sourceLocale } from '../../../locales.ts';
import type { Message } from '../../../message.ts';
import { pseudoMessage } from '../../../pseudo.ts';
import { formatMessage } from '../../../translate.ts';

export const systemMailEn = {
  'system_mail.sign_in.place.main': 'SuperSEO',
  'system_mail.sign_in.place.admin': 'the SuperSEO admin app',
  'system_mail.sign_in.subject': 'Your sign-in link for {place}',
  'system_mail.sign_in.body': 'Someone asked to sign in to {place} with this address.',
  'system_mail.sign_in.button': 'Open the sign-in page',
  'system_mail.sign_in.expires': 'The link works once, for 15 minutes, in the browser that asked for it.',
  'system_mail.sign_in.ignore': 'If it was not you, do nothing. Nobody is signed in without this link.',

  'system_mail.member_invitation.subject': '{who} invited you to {organization} on SuperSEO',
  'system_mail.member_invitation.body':
    '{who} invited you to join {organization} on SuperSEO, with the role {role}.',
  'system_mail.member_invitation.button': 'See the invitation',
  'system_mail.member_invitation.accept':
    'Sign in with this address, {email}, to accept it. The invitation is open until {day}.',
  'system_mail.member_invitation.ignore': 'If you do not know them, do nothing.',

  'system_mail.customer_invitation.subject': 'SuperSEO invited you to {organization} on SuperSEO',
  'system_mail.customer_invitation.body':
    'SuperSEO invited you to join {organization} on SuperSEO, with the role {role}.',
  'system_mail.customer_invitation.button': 'See the invitation',
  'system_mail.customer_invitation.accept':
    'Sign in with this address, {email}, to accept it. The invitation is open until {day}.',
  'system_mail.customer_invitation.ignore': 'If you do not know them, do nothing.',

  'system_mail.staff_invitation.subject': "You were invited to the SuperSEO platform's team",
  'system_mail.staff_invitation.body': "You were invited to the platform's own team, with the role {role}.",
  'system_mail.staff_invitation.button': 'Open the admin app',
  'system_mail.staff_invitation.accept':
    'Sign in with this address, {email}. Your place opens with the first sign-in.',
} as const satisfies Record<string, Message>;

export type SystemMailKey = keyof typeof systemMailEn;
export type SystemMailCatalog = Readonly<Record<SystemMailKey, Message>>;

export const systemMailCatalogs: Readonly<Record<Locale, SystemMailCatalog>> = { en: systemMailEn };

export function formatSystemMail(
  locale: AnyLocale,
  key: SystemMailKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const catalog = systemMailCatalogs[sourceLocale(locale)] ?? systemMailEn;
  const message = catalog[key];
  return formatMessage(locale, locale === pseudoLocale.key ? pseudoMessage(message) : message, values);
}
