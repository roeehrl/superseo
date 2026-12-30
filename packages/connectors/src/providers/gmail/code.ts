/**
 * The one fixed rule that reads a sign-in code (D62). Chapter 14 section 4.5, chapter 24 section 10.1.
 *
 * It opens the newest mail from the site's known sender that arrived within 10 minutes after the site asked,
 * and takes the code. Of a mail that Google's search finds beside it, only the header `From` is asked for.
 * Nothing is marked, moved or logged, no raw copy is kept of any request here, and the answer has the code and no
 * word of the mail.
 */
import { z } from 'zod';
import { read } from '../../core/adapter.ts';
import { moment } from '../../core/fields.ts';
import { addressSchema, api, idSchema, unkept } from './client.ts';
import { headerOf, readFull, readHeaders, textOf } from './message.ts';
import { seconds } from './reads.ts';
import { decodeHeader, readAddress } from './words.ts';

export const codeLastsMs = 10 * 60_000;
/** A search for a sender also finds names that look like it. */
const mostCandidates = 5;

const aboutCode =
  /\b(?:code|passcode|pin|otp|one[- ]time|verif\w*|security code|c[oó]digo|codice|bestätigungscode|kod|koodi)\b|código|код|קוד|رمز|代码|验证码|コード|인증/i;

/**
 * What a code looks like: digits, alone or in two groups, or capitals and digits mixed. Never a part of a longer
 * row of groups, such as the number of a telephone.
 */
const shape =
  /(?<![\w./#@:+-]|\d[ \u00a0])(?:\d{3}[ \u00a0-]\d{3}|\d{4}[ \u00a0-]\d{4}|\d{4,8}|(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,5}-[A-Z0-9]{3,5}|(?=[A-Z]*\d)(?=\d*[A-Z])[A-Z0-9]{5,8})(?![\w/@%-]|[.:, \u00a0]\d)/g;

/** The sign between two groups of digits is there for the eye. Among letters it belongs to the code. */
const bare = (text: string) => (/[A-Z]/.test(text) ? text : text.replace(/[ \u00a0-]/g, ''));

/** A longer line is no line of a mail that brings a code. */
const longestLine = 500;
const codesIn = (line: string) =>
  [
    ...line
      .slice(0, longestLine)
      .replace(/https?:\/\/\S+/gi, ' ')
      .matchAll(shape),
  ].map(({ 0: found, index, input }) => ({
    code: bare(found),
    before: input.slice(0, index),
    after: input.slice(index + found.length),
  }));
const isYear = (code: string) => /^(?:19|20)\d\d$/.test(code);

const isWord = '(?:is|ist|lautet|est|es|è|é|är)';
/** "Your code is 4821", "code: 4821", "code 4821". */
const leadsTo = new RegExp(
  `(?:[:：=]|(?<!\\p{L})(?:${isWord}|הוא|هو)|[为為是は]|(?:${aboutCode.source}))[\\s"'“”«*-]*$`,
  'iu',
);
/** "4821 is your code". */
const isNamedAfter = new RegExp(
  `^["'”»*]*\\s+${isWord}\\s+(?:[\\p{L}'’-]+\\s+){0,4}?(?:${aboutCode.source})`,
  'iu',
);

/** The numbers that a line calls the code, in the sentence that has the word. */
const statedIn = (line: string) =>
  codesIn(line)
    .filter(({ before, after }) => {
      const sentence = before.split(/[.!?]\s/).at(-1) ?? '';
      return (aboutCode.test(sentence) && leadsTo.test(sentence)) || isNamedAfter.test(after);
    })
    .map(({ code }) => code);

/**
 * The code of a mail, or null when it is not clear which of its numbers it is: a wrong one that is typed costs
 * one of the tries that the site allows. In the order of trust: the one that is called the code, the one that
 * stands alone on its line, the only one on the lines about a code, the only one there is.
 */
export function readCode(subject: string, text: string): string | null {
  const lines = [subject, ...text.split('\n')].map((line) => line.trim()).filter((line) => line !== '');
  const only = (codes: Iterable<string>) => {
    const [first, second] = new Set(codes);
    return second === undefined ? (first ?? null) : null;
  };
  // "Your code is:" and the code on the line below.
  const below = lines.flatMap((line, at) =>
    aboutCode.test(line) && /[:：]\s*$/.test(line) ? (alone(lines[at + 1] ?? '') ?? []) : [],
  );
  const stated = lines.flatMap(statedIn).filter((code) => !isYear(code));
  if (below.length > 0) return only([...below, ...stated]);
  const single = lines.flatMap((line) => alone(line) ?? []);
  if (stated.length > 0) {
    const code = only(stated);
    return single.length === 0 || (code !== null && single.includes(code)) ? code : null;
  }
  if (single.length > 0) return only(single);
  const among = (some: string[]) =>
    some.flatMap((line) => codesIn(line).map(({ code }) => code)).filter((code) => !isYear(code));
  const beside = among(lines.filter((line) => aboutCode.test(line)));
  return only(beside.length > 0 ? beside : among(lines));
}

/** The code of a line that has nothing else. */
function alone(line: string): string | null {
  // Some mails set the digits apart: "4 8 1 2 0 7".
  const joined = /^(?:\d ){3,7}\d$/.test(line) ? line.replaceAll(' ', '') : line;
  const [found] = codesIn(joined);
  return found !== undefined && found.code === bare(joined) ? found.code : null;
}

export const signInCode = read({
  args: z.strictObject({ sender: addressSchema, asked_at: moment }),
  capability: 'mail.read',
  async run(context, { sender, asked_at }) {
    const none = { found: false, code: null, arrived_at: null };
    const from = new Date(asked_at).getTime();
    const { body } = await context.http.send({
      url: `${api}/messages`,
      query: {
        q: `from:${sender} after:${seconds(asked_at, 1)}`,
        includeSpamTrash: true,
        maxResults: mostCandidates,
        fields: 'messages/id,resultSizeEstimate',
      },
      ...(await unkept(context)),
      answer: z.object({
        messages: z.array(z.object({ id: idSchema })).default([]),
        resultSizeEstimate: z.int(),
      }),
    });
    // The newest first, as Gmail lists them.
    for (const { id } of body.messages) {
      const { payload, internalDate } = await readHeaders(context, id, ['From'], await unkept(context));
      if (readAddress(headerOf(payload.headers, 'From'))?.address !== sender) continue;
      const arrived = internalDate?.getTime() ?? 0;
      if (arrived > from + codeLastsMs) continue;
      if (arrived < from) return none;
      const message = await readFull(context, id);
      const subject = decodeHeader(headerOf(message.payload.headers, 'Subject') ?? '');
      return {
        found: true,
        code: readCode(subject, await textOf(context, message)),
        arrived_at: message.internalDate.toISOString(),
      };
    }
    return none;
  },
});
