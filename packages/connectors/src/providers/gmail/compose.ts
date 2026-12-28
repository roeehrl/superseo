/**
 * Writes a mail: one part of plain text, as a person writes one. No picture that counts, no changed link and
 * no HTML. Chapter 14 sections 6.5 and 7. RFC 5322, 2045 and 2047, and 8058 for the header to unsubscribe.
 */

export interface MailToWrite {
  readonly from: { readonly name: string; readonly address: string };
  readonly to: { readonly name: string; readonly address: string };
  readonly subject: string;
  readonly text: string;
  readonly in_reply_to: string | null;
  readonly references: readonly string[];
  /** The address behind one click, where the mailbox has the header switched on. */
  readonly unsubscribe_url: string | null;
}

const isPlain = (text: string) => /^[ -~]*$/.test(text);

/** A line with an encoded word may be 76 characters long, and no letter may be cut in two. */
function encodeWords(text: string): string {
  const words: string[] = [];
  let word = '';
  for (const letter of text) {
    if (Buffer.byteLength(word + letter) > 39) {
      words.push(word);
      word = '';
    }
    word += letter;
  }
  words.push(word);
  return words.map((part) => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join('\r\n ');
}

const headerText = (text: string) =>
  isPlain(text) && !text.includes('=?') && text.length <= 900 ? text : encodeWords(text);

function mailbox({ name, address }: MailToWrite['to']): string {
  if (name === '') return address;
  return isPlain(name) && !name.includes('=?')
    ? `"${name.replace(/["\\]/g, '\\$&')}" <${address}>`
    : `${encodeWords(name)}\r\n <${address}>`;
}

/** RFC 2045 section 6.7. */
function quotedPrintable(text: string): string {
  return text
    .split('\r\n')
    .map((line) => {
      let written = '';
      let width = 0;
      const bytes = Buffer.from(line);
      bytes.forEach((byte, index) => {
        const isSpace = byte === 0x20 || byte === 0x09;
        const isLast = index === bytes.length - 1;
        const stays = (byte > 0x20 && byte < 0x7f && byte !== 0x3d) || (isSpace && !isLast);
        const piece = stays
          ? String.fromCharCode(byte)
          : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
        if (width + piece.length > 75) {
          written += '=\r\n';
          width = 0;
        }
        written += piece;
        width += piece.length;
      });
      return written;
    })
    .join('\r\n');
}

/** The whole mail. Gmail adds the date, its own `Message-ID` and the signature of the domain. */
export function composeMail(mail: MailToWrite): string {
  const text = `${mail.text.replace(/\r\n?|\n/g, '\r\n').trimEnd()}\r\n`;
  const isSimple = /^[\t\r\n -~]*$/.test(text) && text.split('\r\n').every(({ length }) => length <= 900);
  const headers = [
    `From: ${mailbox(mail.from)}`,
    `To: ${mailbox(mail.to)}`,
    `Subject: ${headerText(mail.subject)}`,
    ...(mail.in_reply_to === null ? [] : [`In-Reply-To: ${mail.in_reply_to}`]),
    ...(mail.references.length === 0 ? [] : [`References: ${mail.references.join('\r\n ')}`]),
    ...(mail.unsubscribe_url === null
      ? []
      : [`List-Unsubscribe: <${mail.unsubscribe_url}>`, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click']),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    `Content-Transfer-Encoding: ${isSimple ? '7bit' : 'quoted-printable'}`,
  ];
  return `${headers.join('\r\n')}\r\n\r\n${isSimple ? text : quotedPrintable(text)}`;
}
