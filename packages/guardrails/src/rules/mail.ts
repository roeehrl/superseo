/** The mechanical rules of mail. Chapter 14 sections 6.2 and 15, chapter 23 section 17. */
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, type MailInput, withoutOptOut } from '../input.ts';
import { type Flag, flag } from '../result.ts';
import { type MessagePace, waitRefused } from '../sending.ts';
import type { Pacing } from '../shapes.ts';
import { findPhrase, fold, plainWords } from '../text/fold.ts';
import { linksOf } from '../text/links.ts';
import { looksLikeMarkup } from '../text/markup.ts';

interface Length {
  words_most?: number;
  sentences_most?: number;
}

/** By kind of lead, and for an editor by what they are. Chapter 14 section 6.2. "Short" is read as the least of them. */
const lengths: Readonly<Record<string, Length>> = {
  buyer: { words_most: 80 },
  partner: { words_most: 80 },
  journalist: { words_most: 200 },
  blogger: { words_most: 200 },
  newsletter_writer: { words_most: 150 },
  creator: { words_most: 80, sentences_most: 5 },
  reviewer: { words_most: 150 },
  curator: { words_most: 80 },
};

export function lengthFor(lead: MailInput['lead'], entry: CheckInput['venue']['fields'] = {}): Length {
  if (lead === null) return {};
  const kind = lead.kind === 'editor' ? (lead.editor_type ?? 'newsletter_writer') : lead.kind;
  const own = entry[kind] ?? entry.body;
  const least = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));
  const words = least(lengths[kind]?.words_most, own?.words_most);
  const sentences = least(lengths[kind]?.sentences_most, own?.sentences_most);
  return {
    ...(words === undefined ? {} : { words_most: words }),
    ...(sentences === undefined ? {} : { sentences_most: sentences }),
  };
}

type Pace = MessagePace;
const pace = (messages_most: number, least: number, most: number): Pace => ({
  messages_most,
  days_between: { least, most },
});
/** How many messages, and how far apart, by the same kinds. Chapter 14 section 6.2. */
const paces: Readonly<Record<string, Pace>> = {
  buyer: pace(3, 3, 7),
  partner: pace(3, 3, 7),
  journalist: pace(2, 3, 7),
  blogger: pace(2, 3, 7),
  newsletter_writer: pace(3, 7, 7),
  creator: pace(2, 5, 7),
  reviewer: pace(2, 3, 7),
  curator: { messages_most: 1, days_between: null },
  // Written to in their project's own channel, and never by mail.
  maintainer: { messages_most: 0, days_between: null },
  contributor: { messages_most: 0, days_between: null },
};

/** The stricter of two: fewer messages, and the days that both allow. */
export function stricterPace(a: Pace, b: Partial<Pace>): Pace {
  const messages_most = Math.min(a.messages_most, b.messages_most ?? a.messages_most);
  const [one, other] = [a.days_between, b.days_between ?? null];
  if (one === null || other === null) return { messages_most, days_between: one ?? other };
  const least = Math.max(one.least, other.least);
  return { messages_most, days_between: { least, most: Math.max(least, Math.min(one.most, other.most)) } };
}

/** What the entry for a kind of lead allows. The entry and the organization can only make it stricter. */
export function paceFor(
  lead: Pick<NonNullable<MailInput['lead']>, 'kind' | 'editor_type'>,
  entries: readonly (Pacing | null)[],
): Pace {
  const kind = lead.kind === 'editor' ? (lead.editor_type ?? 'journalist') : lead.kind;
  const standard = paces[kind] ?? { messages_most: emailPacing.sequence_steps_most, days_between: null };
  return entries.reduce<Pace>(
    (held, entry) =>
      entry === null
        ? held
        : stricterPace(held, {
            ...(entry.messages_most === undefined ? {} : { messages_most: entry.messages_most }),
            ...(entry.days_between_messages === undefined
              ? {}
              : { days_between: entry.days_between_messages }),
          }),
    standard,
  );
}

/** The message without its opt-out line, its signature and the text it answers. */
export function messageOnly(body: string, optOut: string | null): string {
  const own = body
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))
    .join('\n')
    .replace(/\n--\s*\n[\s\S]*$/, '');
  return (optOut === null || optOut.trim() === '' ? own : own.replace(optOut.trim(), '')).trim();
}

const sentencesOf = (text: string): number =>
  text
    .split(/(?<=[.!?])\s+|\n{2,}/)
    // A greeting and a name at the end are no sentences.
    .filter((one) => plainWords(one).length > 3).length;

/** Words that say an address is read by nobody, or that a desk writes and no person. */
const desks = new Set(
  `team support sales marketing info hello contact no-reply noreply newsletter office admin press outreach
  founders customer success growth service help desk department staff crew company inc llc ltd gmbh`.split(
    /\s+/,
  ),
);

export function isPersonName(name: string, orgName: string, products: readonly string[]): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || /[@\d]/.test(name)) return false;
  // "Dana from Codonic" and "Dana Reyes, Codonic" are a person who says who they write for.
  const own = name.split(/\s+(?:from|at|of|@)\s+|\s*[,|(–-]\s+/i)[0]?.trim() ?? name;
  if (plainWords(own).some((word) => desks.has(word))) return false;
  return ![orgName, ...products].some((one) => one !== '' && fold(one) === fold(own));
}

const optOutWords =
  /\b(?:unsubscribe|opt[- ]?out|stop hearing|not hear from me|no more (?:e-?mails?|messages?)|don['’]t want (?:to hear|another)|(?:won['’]t|will not|not) (?:write|e-?mail|contact|bother)(?: to)?(?: you)? again|(?:reply|answer|write)(?: with)? ["“‘']?(?:no|stop)\b|abmelden|austragen|désabonner|désinscrire|darse de baja|cancelar la suscripción|disiscri\w+|afmelden|avregistrera|abbestellen)\b/i;

const tracking =
  /<img\b[^>]*(?:\b(?:width|height)\s*=\s*["']?[01](?:px)?["'\s>]|display\s*:\s*none)|<img\b[^>]*src\s*=\s*["'][^"']*\/(?:open|track|pixel|beacon)[^"']*|\/(?:open|pixel|beacon)\.gif/i;
/** Addresses that only pass a click on. */
const redirects =
  /(?:^|\.)(?:list-manage\.com|sendgrid\.net|mailchi\.mp|hubspotlinks\.com|mandrillapp\.com|bit\.ly|tinyurl\.com|t\.co|lnkd\.in|ow\.ly)$/;

export function mailRules(input: CheckInput): Flag[] {
  const { mail, version } = input;
  if (mail === null) return [];
  const body = withoutOptOut(version.body ?? '', mail);
  const flags: Flag[] = [];
  const message = messageOnly(body, mail.opt_out_line);

  const length = lengthFor(mail.lead, input.venue.fields);
  const words = message.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  // An answer to someone who wrote to us is as long as their question needs.
  if (mail.kind !== 'answer') {
    if (length.words_most !== undefined && words > length.words_most)
      flags.push(
        flag('mail_word_limit', '', `${words} of ${length.words_most} words for a ${mail.lead?.kind}.`),
      );
    const sentences = sentencesOf(message);
    if (length.sentences_most !== undefined && sentences > length.sentences_most)
      flags.push(
        flag(
          'mail_word_limit',
          '',
          `${sentences} sentences for a ${mail.lead?.kind}: about three, and the terms.`,
        ),
      );
  }
  const isFirst = mail.kind !== 'answer' && mail.position === 1;
  if (isFirst && /^\s*(?:re|aw|fwd?|sv|antw)\s*:/i.test(mail.subject ?? ''))
    flags.push(
      flag(
        'mail_false_reply',
        mail.subject ?? '',
        'A first message is no answer: take "Re:" out of the subject.',
      ),
    );
  if (!isPersonName(mail.sender_name, mail.org_name, [input.product.name, ...input.names.own]))
    flags.push(
      flag(
        'mail_sender_not_person',
        mail.sender_name,
        'Mail goes out under the name of a person. Set it on the mailbox.',
      ),
    );

  const links = linksOf(body).filter(({ words: one }) => !(mail.opt_out_line ?? '').includes(one));
  if (looksLikeMarkup(body))
    flags.push(flag('mail_not_plain_one_link', '', 'Mail is plain text, with no markup.'));
  if (links.length > emailPacing.links_per_message_most)
    flags.push(
      flag(
        'mail_not_plain_one_link',
        links[1]?.words ?? '',
        `${links.length} links. A message has one at most.`,
      ),
    );
  const hasLine =
    mail.opt_out_line !== null && mail.opt_out_line.trim() !== ''
      ? findPhrase(body, mail.opt_out_line).length > 0 || body.includes(mail.opt_out_line.trim())
      : optOutWords.test(body);
  if (mail.kind !== 'answer' && !hasLine)
    flags.push(flag('mail_no_opt_out', '', 'The line that says how to hear no more from you is missing.'));
  if (isFirst && mail.attachments > 0)
    flags.push(flag('mail_first_attachment', '', 'A first message has no attachment.'));
  if (tracking.test(body))
    flags.push(flag('mail_tracking', '', 'A tracking pixel is never sent. Remove the image.'));
  for (const { words: one, host } of links) {
    if (redirects.test(host) && !input.minted_hosts.includes(host))
      flags.push(flag('mail_tracking', one, 'This link passes through a tracker. Use the address itself.'));
  }
  return flags;
}

/** For the Rulebook check: whether this step of a sequence is one the entry for the kind of lead allows. */
export function messagePace(input: CheckInput): Flag[] {
  const { mail } = input;
  if (mail === null || mail.kind !== 'step' || mail.lead === null) return [];
  const allowed = paceFor(mail.lead, [input.venue.pacing, input.override.pacing]);
  const who = input.venue.name;
  const flags: Flag[] = [];
  if (mail.position > allowed.messages_most)
    flags.push(
      flag(
        'message_pace',
        '',
        `${who}: this is message ${mail.position}, and ${allowed.messages_most} is the most for this kind of lead.`,
      ),
    );
  const wait = mail.wait_days === null ? null : waitRefused(mail.position, mail.wait_days, allowed);
  if (wait !== null) flags.push(flag('message_pace', '', wait));
  return flags;
}
