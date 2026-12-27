/**
 * Delivery reports and feedback reports, read by rule and with no model. RFC 3464, 3463 and 5965, chapter 14
 * sections 4.4 and 8.1.
 */
import { readAddress } from './words.ts';

/**
 * What became of the mail for one person.
 *   hard          the address or its domain does not exist: the address goes on the do-not-contact list
 *   soft          a full mailbox or a busy server: tried again
 *   policy_block  the receiving server refused it as unwanted or unsigned: the mailbox pauses
 *   failed        refused for good for another reason, such as its size. That person is stopped, and nothing is
 *                 said of the address or of the mailbox
 */
export type Outcome = 'hard' | 'soft' | 'policy_block' | 'failed' | 'delivered';

export interface FailedRecipient {
  /** Null when the report does not say whom it is about. */
  readonly address: string | null;
  readonly outcome: Outcome;
  /** False: the server that holds the mail goes on trying by itself. Sent again, it could arrive twice. */
  readonly is_final: boolean;
  /** `5.1.1`, or null. */
  readonly status: string | null;
  /** What the receiving server said, in its own words: text from outside. */
  readonly diagnostic: string | null;
  /** It is a refusal that names spam, which counts as a complaint. */
  readonly names_spam: boolean;
}

export type Report =
  | { readonly kind: 'delivery'; readonly recipients: readonly FailedRecipient[] }
  /** A provider passes on that someone marked the mail. Its type is `abuse` for a complaint. */
  | { readonly kind: 'feedback'; readonly type: string; readonly address: string | null };

const gone =
  /domain (?:name )?not found|no such (?:domain|user|mailbox|recipient|address|person)|(?:user|recipient|mailbox) (?:is )?unknown|unknown (?:user|recipient|mailbox)|does(?: not|n['’]t) exist|nxdomain|(?:address|mailbox|recipient|user) not found|address (?:could not|couldn['’]t) be found|find the recipient domain|no mailbox (?:here|by)|(?:account|mailbox)(?: that you tried to reach)? (?:is|has been) (?:disabled|inactive|deactivated)/i;
const busy =
  /(?:mailbox|inbox) (?:is )?full|over ?quota|insufficient (?:system )?storage|out of storage|gr[ea]y-?list|receiving e?mail (?:too quickly|at a rate)/i;
/** The limits of a server for one transaction are called a policy too, and are no judgment of the mail. */
const unwanted =
  /spam|unsolicited|\bblock(?:ed|list)|blacklist|black hole|denylist|reputation|suspicious|\bpolicy\b(?! size)|unauthenticated|\b(?:spf|dkim|dmarc)\b/i;
/** The server did not take the address or the domain of the one who sends. */
const ofSender =
  /\bsender(?:['’]s)?(?: address| domain| verif\w*)? (?:was |is )?(?:reject|refus|denied|not found|does not exist|fail|invalid|unknown)|\bbad (?:outbound )?sender\b/i;
const passing = /try again later|connection expired|temporary system problem/i;

/** By RFC 3463: the class (4 or 5) says how long it holds, and the two numbers after it say what it is about. */
export function outcomeOf(given: string | null, action: string, diagnostic: string): Outcome {
  const status = given ?? '';
  if (/^(?:delivered|relayed|expanded)$/.test(action)) return 'delivered';
  if (action === 'delayed') return 'soft';
  if (action !== 'failed' && status.startsWith('2.')) return 'delivered';
  // The numbers of an address are for both sides: 1.7 and 1.8 are about ours.
  if (/^[45]\.1\.[78]$/.test(status) || ofSender.test(diagnostic)) return 'policy_block';
  if (busy.test(diagnostic)) return 'soft';
  if (/^5\.(?:1\.(?:1|2|3|6|10)|2\.1)$/.test(status)) return 'hard';
  // Microsoft's answer for an address that its customer does not have.
  if (status === '5.4.1' && /recipient address rejected/i.test(diagnostic)) return 'hard';
  if (unwanted.test(diagnostic)) return 'policy_block';
  if (status === '5.1.0' || gone.test(diagnostic)) return 'hard';
  const isForNow = status === '' ? /^4\d\d\b/.test(diagnostic) : status.startsWith('4.');
  // The class of security and policy. Some servers use it for their own trouble too.
  if (/^[45]\.7\./.test(status)) return isForNow && passing.test(diagnostic) ? 'soft' : 'policy_block';
  return isForNow || /^5\.(?:2\.2|3\.1|4\.5)$/.test(status) ? 'soft' : 'failed';
}

/** Blocks of `Name: value`, with an empty line between them and a space before what goes on. */
export function readBlocks(text: string): Map<string, string>[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n[ \t]+/g, ' ')
    .split(/\n\s*\n/)
    .map((block) => {
      const fields = new Map<string, string>();
      for (const line of block.split('\n')) {
        const at = line.indexOf(':');
        if (at > 0) fields.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
      }
      return fields;
    })
    .filter((fields) => fields.size > 0);
}

/** `rfc822; someone@example.com`. */
const recipientOf = (value: string | undefined) =>
  readAddress(value?.slice(value.indexOf(';') + 1) ?? null)?.address ?? null;

const statusIn = (text: string) => /(?<![\d.])([245]\.\d{1,3}\.\d{1,3})(?![\d.])/.exec(text)?.[1] ?? null;

const recipient = (address: string | null, status: string | null, action: string, diagnostic: string) => {
  const outcome = outcomeOf(status, action, diagnostic);
  return {
    address,
    outcome,
    is_final: action !== 'delayed',
    status,
    diagnostic: diagnostic === '' ? null : diagnostic.slice(0, 1_000),
    names_spam: outcome === 'policy_block' && /\bspam|unsolicited|\bjunk\b/i.test(diagnostic),
  };
};

export function readDeliveryStatus(blocks: readonly Map<string, string>[]): Report | null {
  const recipients = blocks
    .filter((fields) => fields.has('final-recipient') || fields.has('original-recipient'))
    .map((fields) => {
      const said = fields.get('diagnostic-code') ?? '';
      const diagnostic = said.replace(/^[\w-]+;\s*/, '');
      const status = statusIn(fields.get('status') ?? '');
      // "5.0.0" says nothing, where the server's own words have the better number.
      const better =
        status === null || /^[45]\.0\.0$/.test(status) ? (statusIn(diagnostic) ?? status) : status;
      // The address that we wrote to, where the server passed the mail on to another one.
      const address =
        recipientOf(fields.get('original-recipient')) ?? recipientOf(fields.get('final-recipient'));
      return recipient(address, better, (fields.get('action') ?? '').toLowerCase(), diagnostic);
    });
  return recipients.length === 0 ? null : { kind: 'delivery', recipients };
}

export function readFeedback(blocks: readonly Map<string, string>[]): Report | null {
  const fields = blocks.find((block) => block.has('feedback-type'));
  if (fields === undefined) return null;
  const type = (fields.get('feedback-type') ?? '').toLowerCase();
  return {
    kind: 'feedback',
    type,
    address: readAddress(fields.get('original-rcpt-to') ?? null)?.address ?? null,
  };
}

/** Where the copy of our own mail begins, by a line that says so, by a quote or by the headers of a mail. */
const copyBegins =
  /^(?:>|(?:Received|Return-Path|DKIM-Signature|MIME-Version):|[\s\-_=*#]*(?:below this line|(?:here|this|below|following) is (?:a|the) (?:copy|original)|(?:a )?copy of (?:the|your) (?:original )?(?:message|mail|e-mail|email)|(?:the |your )?original (?:message|mail|e-mail|email)(?: (?:follows|headers?|text))?[\s\-_=*#:]*$|(?:the |your )?(?:returned message|message (?:headers?|text|body))(?: follows)?[\s\-_=*#:]*$|message truncated))/i;

/** The words of the server alone. What we wrote ourselves is no judgment of our mail, and nor is its subject. */
function wordsOfServer(text: string): string {
  const lines = text.split('\n');
  const end = lines.findIndex((line) => copyBegins.test(line));
  return lines
    .slice(0, end < 0 ? undefined : end)
    .filter((line) => !/^\s*subject:/i.test(line))
    .join('\n')
    .trim()
    .slice(0, 5_000);
}

const goesOn =
  /\bwill (?:automatically |be )?(?:retry|retried|try again|tr(?:y|ied) (?:it )?again|(?:keep|continue) (?:trying|retrying|to (?:try|retry|be)))|\b(?:is|was|been) delayed\b|warning (?:message )?only|do(?: not|n['’]t) need to resend/i;
const didNotArrive =
  /(?:\bnot|n['’]t|\bunable to) (?:be |been )?(?:able to )?(?:deliver|sent\b|reach)|undeliver|\bdelivery (?:has |to [^\n]{1,200} )?fail|\b(?:was|were|been) (?:rejected|refused|blocked|returned|bounced)|\b(?:message|mail) (?:rejected|refused|blocked)|\bpermanent(?:ly)? (?:error|fail|fatal)|returned (?:mail|to sender)|(?:^|[\n:;(]|\berror|\bcode)\s*[45][05]\d[ -]/i;

/**
 * A server that writes no report in the form of the standard: from its words alone. Null when they do not say
 * what became of a mail. It is then read as any other mail, and never counted as a bounce.
 */
export function readPlainReport(failed: string | null, text: string): Report | null {
  const words = wordsOfServer(text);
  const status = statusIn(words);
  const address = readAddress(failed)?.address ?? null;
  const isDelay = goesOn.test(words);
  const isFailure = failed !== null || /^[45]/.test(status ?? '') || didNotArrive.test(words);
  if (!isDelay && !isFailure) return null;
  return {
    kind: 'delivery',
    recipients: [recipient(address, status, isDelay ? 'delayed' : 'failed', words)],
  };
}
