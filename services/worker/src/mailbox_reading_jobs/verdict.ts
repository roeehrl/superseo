/**
 * What a mail that came in is, where code can tell: a delivery report, a report of a complaint, an automatic reply
 * and a plain opt-out. No model and no budget stands between these and what they stop. Null: somebody wrote it, and
 * the Sorter says what they want. Chapter 14 sections 4.4, 8.1 and 8.2, chapter 22 section 12.
 */
import type { MainInput } from '@superseo/api-contract/ops';
import type { IncomingMail, MailReport } from './mail.ts';
import { plainOptOut } from './opt-out.ts';
import { marksIn, ownWords, sortByHeaders } from './rules.ts';
import { successorIn } from './successor.ts';

type Sort = MainInput<'thread.kind_set'>;

export interface Verdict
  extends Pick<
    Sort,
    'kind' | 'detail' | 'words' | 'return_date' | 'named_colleague' | 'is_complaint' | 'is_hostile'
  > {
  /** Refused for good, for a reason that says nothing of the address: that person gets no more. */
  readonly stops_person?: boolean;
  /** Who wrote it is a server or a provider, and its address is nobody's that could be written to. */
  readonly from_program: boolean;
  /** A report that settles nothing: it is kept in the thread, and nothing is counted, moved or told by it. */
  readonly is_note?: boolean;
  /** They left, and the words send us to somebody whom no rule can read. A person looks. */
  readonly names_somebody?: boolean;
}

/** A server says that the mail arrived, or something else that asks for nothing. */
const noted = (words: string): Verdict => ({
  kind: 'out_of_office',
  detail: 'automatic_acknowledgement',
  words,
  from_program: true,
  is_note: true,
});
/** A busy server that is still tried: a soft bounce whose end is open (14 section 4.4). */
const delayed = (words: string): Verdict => ({
  kind: 'bounce',
  detail: 'soft',
  words: `delayed: ${words}`,
  from_program: true,
  is_note: true,
});

type Recipient = Extract<MailReport, { kind: 'delivery' }>['recipients'][number];
/** The one that asks for the most comes first, for a report that names nobody we wrote to. */
const gravest = ['policy_block', 'hard', 'failed', 'soft', 'delivered'] as const;
const graver = (one: Recipient, other: Recipient): number =>
  gravest.indexOf(one.outcome) - gravest.indexOf(other.outcome);

function ofDelivery(recipients: readonly Recipient[], theirs: ReadonlySet<string>): Verdict {
  const named = recipients.filter(({ address }) => address !== null && theirs.has(address.toLowerCase()));
  const [about] = (named.length > 0 ? named : [...recipients]).sort(graver);
  if (about === undefined) return noted('delivery report');
  const { outcome, status, names_spam } = about;
  const words = status ?? 'delivery report';
  if (outcome === 'delivered') return noted(words);
  if (!about.is_final) return delayed(words);
  const bounce = { kind: 'bounce', words, from_program: true } as const;
  if (outcome === 'failed') return { ...bounce, detail: null, stops_person: true };
  // A refusal that names spam is counted as a complaint too (14 section 4.4).
  return { ...bounce, detail: outcome, ...(names_spam ? { is_complaint: true } : {}) };
}

/** Marks of an automatic reply that is older than RFC 3834. */
function isAutomaticReply(headers: IncomingMail['headers']): boolean {
  const auto = headers['auto-submitted']?.trim().toLowerCase() ?? '';
  if (auto !== '') return !auto.startsWith('no');
  return (
    headers['x-autoreply'] !== undefined ||
    headers['x-autorespond'] !== undefined ||
    /auto[_-]?reply/i.test(headers.precedence ?? '')
  );
}

/** An opt-out that is longer than this may hold more: the Sorter reads it for its marks as well. */
const shortOptOut = 240;
export const isLongOptOut = (mail: IncomingMail, verdict: Verdict): boolean =>
  verdict.kind === 'unsubscribe' && !verdict.from_program && ownWords(mail.text).length > shortOptOut;

/** "I have left for lunch" is no goodbye. */
const hasLeft =
  /\b(?:i|she|he)(?:['’](?:ve|s)| have| has)? (?:now |since |recently )?left\b(?! (?:for|early|the (?:office|building))\b)|\b(?:am|is|are)?\s*no longer (?:at|in this|part of|working)\b/i;

function ofAutomaticReply(
  mail: IncomingMail,
  auto: string,
  theirs: ReadonlySet<string>,
  own: string | null,
): Verdict | null {
  const sent_at = mail.happened_at.toISOString();
  const sorted = sortByHeaders({ headers: { 'auto-submitted': auto } }, mail.text, sent_at);
  if (sorted === null) return null;
  const { kind, words, return_date } = sorted;
  const said = ownWords(mail.text);
  const left =
    sorted.detail === 'left_or_new_address' ||
    (sorted.detail === 'away' && return_date === null && hasLeft.test(said));
  if (!left)
    return { kind, detail: sorted.detail as Sort['detail'], words, return_date, from_program: false };
  const known = new Set([...theirs, own, mail.from?.address].flatMap((one) => one?.toLowerCase() ?? []));
  const { named, points_on } = successorIn(said, known, mail.from?.name ?? null);
  return {
    kind,
    detail: 'left_or_new_address',
    words,
    return_date: null,
    named_colleague: named,
    from_program: false,
    names_somebody: named === null && points_on,
  };
}

/** `theirs`: the addresses of the people at the lead, in small letters. `own`: the address of the mailbox. */
export function verdictOf(
  mail: IncomingMail,
  theirs: ReadonlySet<string>,
  own: string | null = null,
): Verdict | null {
  const { report, headers, text, from } = mail;
  if (report?.kind === 'delivery') return ofDelivery(report.recipients, theirs);
  if (report?.kind === 'feedback') {
    if (report.type !== 'abuse') return noted(`feedback report: ${report.type || 'no type'}`);
    return {
      kind: 'unsubscribe',
      detail: 'complaint',
      is_complaint: true,
      words: 'feedback report: abuse',
      from_program: true,
    };
  }
  if (isAutomaticReply(headers)) {
    const sorted = ofAutomaticReply(mail, headers['auto-submitted'] ?? 'auto-replied', theirs, own);
    if (sorted !== null) return sorted;
  }
  // A server whose words do not say what became of a mail: it is no bounce, and nobody who could want something.
  if (/^mailer-daemon@/i.test(from?.address ?? '')) return noted('mailer-daemon');
  const said = ownWords(text);
  const words = plainOptOut(said);
  if (words === null) return null;
  const marks = marksIn(said);
  const detail = marks.is_complaint || marks.is_hostile ? 'complaint' : 'asks_to_stop';
  return { kind: 'unsubscribe', detail, words, ...marks, from_program: false };
}
