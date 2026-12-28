/** The words of the platform auth and invitation mails, formatted through `@superseo/i18n`. */
import { type AnyLocale, defaultLocale, directionOf, formatSystemMail, localeEntry } from '@superseo/i18n';
import type { Mail } from './mailer.ts';

const safe = (text: string): string => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** A name that someone typed goes on one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

function letter(
  locale: AnyLocale,
  parts: { before: readonly string[]; button: string; url: string; after: readonly string[] },
) {
  const paragraph = (text: string) =>
    `<p style="margin:0 0 16px;font:16px/1.5 sans-serif;color:#1c1c1c">${safe(text)}</p>`;
  return {
    text: [...parts.before, `${parts.button}:\n${parts.url}`, ...parts.after].join('\n\n'),
    html: [
      `<!doctype html><html lang="${safe(locale)}" dir="${directionOf(locale)}"><body style="margin:0;padding:24px;background:#ffffff">`,
      ...parts.before.map(paragraph),
      `<p style="margin:0 0 16px"><a href="${safe(parts.url)}" style="font:16px/1.5 sans-serif">${safe(parts.button)}</a></p>`,
      ...parts.after.map(paragraph),
      '</body></html>',
    ].join('\n'),
  };
}

export function signInMail(options: {
  to: string;
  url: string;
  app: 'main' | 'admin';
  key: string;
  locale?: AnyLocale;
}): Mail {
  const locale = options.locale ?? defaultLocale;
  const place = formatSystemMail(
    locale,
    options.app === 'main' ? 'system_mail.sign_in.place.main' : 'system_mail.sign_in.place.admin',
  );
  return {
    kind: 'sign_in',
    to: options.to,
    key: options.key,
    subject: formatSystemMail(locale, 'system_mail.sign_in.subject', { place }),
    ...letter(locale, {
      before: [formatSystemMail(locale, 'system_mail.sign_in.body', { place })],
      button: formatSystemMail(locale, 'system_mail.sign_in.button'),
      url: options.url,
      after: [
        formatSystemMail(locale, 'system_mail.sign_in.expires'),
        formatSystemMail(locale, 'system_mail.sign_in.ignore'),
      ],
    }),
  };
}

export function invitationMail(options: {
  to: string;
  url: string;
  organization: string;
  /** Null when the platform invites the first owner (customer invitation). */
  invitedBy: string | null;
  role: string;
  expiresAt: Date;
  key: string;
  locale?: AnyLocale;
}): Mail {
  const locale = options.locale ?? defaultLocale;
  const organization = oneLine(options.organization);
  const { intl } = localeEntry(locale);
  const day = new Intl.DateTimeFormat(intl, { dateStyle: 'long', timeZone: 'UTC' }).format(options.expiresAt);
  if (options.invitedBy === null) {
    const values = { organization, role: options.role, email: options.to, day };
    return {
      kind: 'invitation',
      to: options.to,
      key: options.key,
      subject: formatSystemMail(locale, 'system_mail.customer_invitation.subject', values),
      ...letter(locale, {
        before: [formatSystemMail(locale, 'system_mail.customer_invitation.body', values)],
        button: formatSystemMail(locale, 'system_mail.customer_invitation.button'),
        url: options.url,
        after: [
          formatSystemMail(locale, 'system_mail.customer_invitation.accept', values),
          formatSystemMail(locale, 'system_mail.customer_invitation.ignore'),
        ],
      }),
    };
  }
  const values = {
    who: oneLine(options.invitedBy),
    organization,
    role: options.role,
    email: options.to,
    day,
  };
  return {
    kind: 'invitation',
    to: options.to,
    key: options.key,
    subject: formatSystemMail(locale, 'system_mail.member_invitation.subject', values),
    ...letter(locale, {
      before: [formatSystemMail(locale, 'system_mail.member_invitation.body', values)],
      button: formatSystemMail(locale, 'system_mail.member_invitation.button'),
      url: options.url,
      after: [
        formatSystemMail(locale, 'system_mail.member_invitation.accept', values),
        formatSystemMail(locale, 'system_mail.member_invitation.ignore'),
      ],
    }),
  };
}

export function staffMail(options: {
  to: string;
  url: string;
  role: string;
  key: string;
  locale?: AnyLocale;
}): Mail {
  const locale = options.locale ?? defaultLocale;
  const values = { role: options.role, email: options.to };
  return {
    kind: 'invitation',
    to: options.to,
    key: options.key,
    subject: formatSystemMail(locale, 'system_mail.staff_invitation.subject'),
    ...letter(locale, {
      before: [formatSystemMail(locale, 'system_mail.staff_invitation.body', values)],
      button: formatSystemMail(locale, 'system_mail.staff_invitation.button'),
      url: options.url,
      after: [formatSystemMail(locale, 'system_mail.staff_invitation.accept', values)],
    }),
  };
}
