/** The words of the platform auth and invitation mails, formatted through `@superseo/i18n` with Chartroom tokens. */
import { type AnyLocale, defaultLocale, directionOf, formatSystemMail, localeEntry } from '@superseo/i18n';
import { day as color, radius } from '../../../../../packages/ui/src/tokens/index.ts';
import type { Mail } from './mailer.ts';

const safe = (text: string): string => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** A name that someone typed goes on one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const face = "'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
const titleFace = "'Bricolage Grotesque','Avenir Next','Segoe UI',system-ui,sans-serif";
const style = (size: number, height: number, more = '', family = face): string =>
  `margin:0;font-family:${family};font-size:${size}px;line-height:${height}px;${more}`;
const gap = (px: number): string =>
  `<div style="height:${px}px;line-height:${px}px;font-size:1px">&nbsp;</div>`;

function letter(
  locale: AnyLocale,
  parts: { before: readonly string[]; button: string; url: string; after: readonly string[] },
) {
  const paragraph = (text: string, more = `color:${color.ink2};`) =>
    `<p style="${style(15, 23, more)}">${safe(text)}</p>`;
  const buttonStyle = style(
    15,
    44,
    `display:inline-block;padding:0 22px;border-radius:${radius.control}px;background:${color.magenta};color:${color.onMagenta};font-weight:600;text-decoration:none;`,
  );
  const footerNote = (text: string) =>
    `<p style="${style(12, 18, `color:${color.ink3};`)}">${safe(text)}</p>`;
  return {
    text: [...parts.before, `${parts.button}:\n${parts.url}`, ...parts.after].join('\n\n'),
    html: [
      `<!doctype html><html lang="${safe(locale)}" dir="${directionOf(locale)}">`,
      '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>',
      `<body style="margin:0;padding:0;background:${color.paper}">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${color.paper}"><tr><td align="center" style="padding:28px 12px 40px">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:616px;background:${color.card};border:1px solid ${color.line};border-radius:${radius.dialog}px;border-collapse:separate">`,
      `<tr><td style="padding:14px 32px;border-bottom:1px solid ${color.line}"><span style="${style(16, 24, `color:${color.ink};font-weight:600;`, titleFace)}">Super<b style="color:${color.magenta}">SEO</b></span></td></tr>`,
      `<tr><td style="padding:28px 32px 24px">${parts.before.map((text) => paragraph(text, `color:${color.ink};`)).join(gap(12))}${gap(20)}<a href="${safe(parts.url)}" style="${buttonStyle}">${safe(parts.button)}</a></td></tr>`,
      ...(parts.after.length === 0
        ? []
        : [
            `<tr><td style="padding:16px 32px 20px;background:${color.chart};border-top:1px solid ${color.line};border-radius:0 0 ${radius.dialog}px ${radius.dialog}px">${parts.after.map(footerNote).join(gap(6))}</td></tr>`,
          ]),
      '</table></td></tr></table></body></html>',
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
