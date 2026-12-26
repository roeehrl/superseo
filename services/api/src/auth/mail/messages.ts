/** The words of the two mails that the sign-in sends. Neither holds a code to type. */
import type { Mail } from './mailer.ts';

const safe = (text: string): string => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** A name that someone typed goes on one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

function letter(parts: { before: readonly string[]; button: string; url: string; after: readonly string[] }) {
  const paragraph = (text: string) =>
    `<p style="margin:0 0 16px;font:16px/1.5 sans-serif;color:#1c1c1c">${safe(text)}</p>`;
  return {
    text: [...parts.before, `${parts.button}:\n${parts.url}`, ...parts.after].join('\n\n'),
    html: [
      '<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#ffffff">',
      ...parts.before.map(paragraph),
      `<p style="margin:0 0 16px"><a href="${safe(parts.url)}" style="font:16px/1.5 sans-serif">${safe(parts.button)}</a></p>`,
      ...parts.after.map(paragraph),
      '</body></html>',
    ].join('\n'),
  };
}

export function signInMail(options: { to: string; url: string; app: 'main' | 'admin'; key: string }): Mail {
  const place = options.app === 'main' ? 'SuperSEO' : 'the SuperSEO admin app';
  return {
    kind: 'sign_in',
    to: options.to,
    key: options.key,
    subject: `Your sign-in link for ${place}`,
    ...letter({
      before: [`Someone asked to sign in to ${place} with this address.`],
      button: 'Open the sign-in page',
      url: options.url,
      after: [
        'The link works once, for 15 minutes, in the browser that asked for it.',
        'If it was not you, do nothing. Nobody is signed in without this link.',
      ],
    }),
  };
}

export function invitationMail(options: {
  to: string;
  url: string;
  organization: string;
  /** Null when the platform invites the first owner. */
  invitedBy: string | null;
  role: string;
  expiresAt: Date;
  key: string;
}): Mail {
  const organization = oneLine(options.organization);
  const who = options.invitedBy === null ? 'SuperSEO' : oneLine(options.invitedBy);
  const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    options.expiresAt,
  );
  return {
    kind: 'invitation',
    to: options.to,
    key: options.key,
    subject: `${who} invited you to ${organization} on SuperSEO`,
    ...letter({
      before: [`${who} invited you to join ${organization} on SuperSEO, with the role ${options.role}.`],
      button: 'See the invitation',
      url: options.url,
      after: [
        `Sign in with this address, ${options.to}, to accept it. The invitation is open until ${day}.`,
        'If you do not know them, do nothing.',
      ],
    }),
  };
}

export function staffMail(options: { to: string; url: string; role: string; key: string }): Mail {
  return {
    kind: 'invitation',
    to: options.to,
    key: options.key,
    subject: "You were invited to the SuperSEO platform's team",
    ...letter({
      before: [`You were invited to the platform's own team, with the role ${options.role}.`],
      button: 'Open the admin app',
      url: options.url,
      after: [`Sign in with this address, ${options.to}. Your place opens with the first sign-in.`],
    }),
  };
}
