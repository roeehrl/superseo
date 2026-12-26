/** What code tells of a message before a model reads anything. Chapter 22 section 12, chapter 14 section 8.1. */
import { isRow, type Row, textOf } from '../shared.ts';

export interface Sorted {
  readonly kind: 'interested' | 'not_now' | 'unsubscribe' | 'bounce' | 'out_of_office' | null;
  readonly detail: string | null;
  readonly between: [];
  readonly confidence: number;
  readonly words: string;
  readonly return_date: string | null;
  readonly later_date: string | null;
  readonly named_colleague: string | null;
  readonly is_complaint: boolean;
  readonly is_hostile: boolean;
}

/** The message without what it quotes of ours: our own opt-out line stands there. */
export function ownWords(text: string): string {
  const lines = text.split(/\r?\n/);
  const cut = lines.findIndex(
    (line, index) =>
      /^\s*(?:-{2,}\s*(?:original message|forwarded message)|_{10,}|from:\s.+@)/i.test(line) ||
      /^\s*(?:on|am|le|el|il|op)\b.{5,}(?:wrote|schrieb|a écrit|escribió|ha scritto|schreef)\s*:\s*$/i.test(
        `${line} ${/:\s*$/.test(line) ? '' : (lines[index + 1] ?? '')}`,
      ),
  );
  return (cut < 0 ? lines : lines.slice(0, cut))
    .filter((line) => !/^\s*>/.test(line))
    .join('\n')
    .trim();
}

const optOut =
  /\bunsubscribe\b|\bopt(?:ing)?[ -]?(?:me )?out\b|\b(?:take|remove|delete) (?:me|us|my (?:name|e-?mail|address)|this address)\b[^.!?\n]{0,30}\b(?:off|from)\b|\bremove me\b|\b(?:stop|quit|cease) (?:e-?mailing|contacting|writing|messaging|sending|spamming)\b|\b(?:do not|don['’]?t|never) (?:e-?mail|contact|write(?: to)?|message) (?:me|us)\b/i;

export const optsOut = (said: string): string | null => optOut.exec(said)?.[0] ?? null;

const complaint =
  /\bspam(?:m(?:er|ing))?\b|\breport(?:ed|ing)? you\b|\bcomplain(?:t|ts|ing)?\b|\bgdpr\b|\billegal\b|\blawyers?\b|\blegal action\b|\bsue you\b|\bhow (?:did|do) you (?:get|have) my\b/i;
const hostile =
  /\bf+u+c+k|\bidiots?\b|\bassholes?\b|\bscum\b|\bgo to hell\b|\bharass(?:ment|ing)?\b|\bthreat(?:en)?\b|\bpiss off\b|\bshame on you\b|\bscam(?:mers?)?\b/i;

/** Marks that words alone set. The model may add one and never takes one away. */
export const marksIn = (said: string) => ({
  is_complaint: complaint.test(said),
  is_hostile: hostile.test(said),
});

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const month = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';

/** The day an absent person is back. Without one the hold is 7 days, so a date it cannot read is left out. */
export function returnDate(text: string, sentAt: string): string | null {
  const after = /\b(?:until|till|through|back|return(?:ing)?|again|from)\b[^\n]{0,60}/gi;
  for (const [near] of text.matchAll(after)) {
    const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(near);
    if (iso !== null) return dateOf(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${month}(?:,? (\\d{4}))?`, 'i').exec(
      near,
    );
    const monthFirst = new RegExp(`\\b${month} (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`, 'i').exec(
      near,
    );
    const found =
      dayFirst !== null
        ? { day: dayFirst[1], name: dayFirst[2], year: dayFirst[3] }
        : monthFirst !== null
          ? { day: monthFirst[2], name: monthFirst[1], year: monthFirst[3] }
          : null;
    if (found === null) continue;
    const sent = new Date(sentAt);
    const at = months.indexOf((found.name ?? '').slice(0, 3).toLowerCase());
    // A month that has passed is the one of next year.
    const year =
      found.year === undefined
        ? sent.getUTCFullYear() + (at < sent.getUTCMonth() ? 1 : 0)
        : Number(found.year);
    return dateOf(year, at, Number(found.day));
  }
  return null;
}
function dateOf(year: number, at: number, day: number): string | null {
  const date = new Date(Date.UTC(year, at, day));
  return date.getUTCMonth() === at && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

function headerOf(message: Row, name: string): string {
  const { headers } = message;
  if (!isRow(headers)) return '';
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  return typeof found === 'string' ? found.toLowerCase().trim() : '';
}

const ruled = (more: Pick<Sorted, 'kind' | 'detail' | 'words'> & Partial<Sorted>): Sorted => ({
  between: [],
  confidence: 1,
  return_date: null,
  later_date: null,
  named_colleague: null,
  is_complaint: false,
  is_hostile: false,
  ...more,
});

/** A delivery report is a Bounce with its code, and an automatic reply is Out of office. */
export function sortByHeaders(message: Row, text: string, sentAt: string): Sorted | null {
  const contentType = headerOf(message, 'content-type');
  const isReport =
    /report-type="?delivery-status/.test(contentType) ||
    headerOf(message, 'x-failed-recipients') !== '' ||
    /^(?:mailer-daemon|postmaster)@/i.test(textOf(message, 'from_address') ?? '');
  if (isReport) {
    const code = /\b([245])\.(\d{1,3})\.\d{1,3}\b/.exec(text);
    // Without a code it is tried again: a hard bounce closes an address for good.
    const detail =
      code === null || code[1] === '4'
        ? 'soft'
        : code[1] === '5' && code[2] === '7'
          ? 'policy_block'
          : 'hard';
    return ruled({ kind: 'bounce', detail, words: code?.[0] ?? 'delivery report' });
  }
  const automatic = headerOf(message, 'auto-submitted');
  if (automatic === '' || automatic.startsWith('no')) return null;
  const said = ownWords(text);
  const kindOf = (): string => {
    if (
      /\b(?:no longer (?:works?|with|employed)|has left|left the company|new (?:e-?mail )?address)\b/i.test(
        said,
      )
    )
      return 'left_or_new_address';
    if (
      /\b(?:prove|verify|confirm) (?:that )?you(?:['’]re| are)\b[^.\n]{0,20}\b(?:human|person|robot)\b/i.test(
        said,
      )
    )
      return 'asks_for_proof';
    if (
      /\b(?:we (?:have )?received|has been received|ticket|case number|will (?:get back|respond|reply))\b/i.test(
        said,
      ) &&
      !/\b(?:away|out of (?:the )?office|on (?:leave|vacation|holiday))\b/i.test(said)
    ) {
      return 'automatic_acknowledgement';
    }
    return 'away';
  };
  const detail = kindOf();
  return ruled({
    kind: 'out_of_office',
    detail,
    words: `Auto-Submitted: ${automatic}`,
    return_date: detail === 'away' ? returnDate(said, sentAt) : null,
  });
}
