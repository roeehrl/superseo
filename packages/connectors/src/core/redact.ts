/**
 * Takes secrets out of text that leaves the program: a log line, an error, an answer, a recording. Chapter
 * 24 section 8: fields marked `secret` are removed by their schema, and this is the second filter, which
 * removes what is named or shaped like a credential. It imports nothing, so every program can use it.
 *
 *   redactText(text)      by shape
 *   redactValue(value)    by the name of a field, and by shape inside its texts
 *   createRedactor(held)  the same, and every value of `held` wherever it stands
 */

export const hidden = '[hidden]';

/** The names of fields, headers and parameters that hold a credential, whatever it looks like. */
const secretName = new RegExp(
  `^(?:x[-_])?(?:${[
    '(?:proxy[-_])?authorization',
    '(?:set[-_])?cookie',
    'password',
    'passwd',
    'app[-_]?password',
    'secret',
    '(?:client|app|consumer|signing|shared|webhook)[-_]?secret',
    '(?:access|refresh|id|bearer|session|csrf|user|auth|oauth|bot|api)[-_]?token',
    '(?:access|refresh)[-_]?jwt',
    'token',
    '(?:api|auth|subscription|consumer|access|private|signing|encryption|service[-_]?account)[-_]?key',
    'code[-_]?verifier',
    'client[-_]?assertion',
    'assertion',
    'credentials?',
    'signature',
    'totp(?:[-_]?seed)?',
    'otp',
  ].join('|')})$`,
  'i',
);
export const isSecretName = (name: string): boolean =>
  secretName.test(name.replace(/([a-z])([A-Z])/g, '$1_$2'));

/** What credentials look like. Each begins in a way that ordinary text does not. */
const shapes: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  // Three parts of base64: a signed token, a pass of a browser session.
  /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g,
  /\bsk-(?:ant-|proj-)?[\w-]{16,}/g,
  /\b(?:AIza[\w-]{30,}|AQ\.[\w.-]{30,})/g,
  /\bya29\.[\w.-]{16,}/g,
  /\b1\/\/0[\w-]{20,}/g,
  /\bGOCSPX-[\w-]{20,}/g,
  /\bgh[pousr]_\w{20,}/g,
  /\bgithub_pat_\w{20,}/g,
  /\bxox[a-z]-[\w-]{10,}/g,
  /\bxkeysib-[A-Za-z0-9._-]+/g,
  /\bxsmtpsib-[A-Za-z0-9._-]+/g,
  /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/g,
  /\bwhsec_[\w+/=]{16,}/g,
  /\bnp_live_[A-Za-z0-9_-]{8,}/g,
  /\bnp_test_[A-Za-z0-9_-]{8,}/g,
  /\bsseo(?:adm)?_(?:code|at|rt|pat|client)_[A-Za-z0-9_-]{20,}\b/g,
  /\bAQ[\w-]{100,}/g,
  /\botpauth:\/\/[^\s"'<>]+/gi,
];
const named: readonly [RegExp, string][] = [
  [/\b(Bearer|Basic|DPoP)\s+[\w.~+/=-]{8,}/gi, `$1 ${hidden}`],
  // A name and a password inside an address.
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${hidden}@`],
];
/** `name=value` in an address or a form, and `"name": "value"` in JSON that was made into text. */
const assigned = /([\w-]+)(=|"\s*:\s*")([^&\s"'<>#]+)/g;

export function redactText(text: string): string {
  let clean = text;
  for (const shape of shapes) clean = clean.replace(shape, hidden);
  for (const [shape, by] of named) clean = clean.replace(shape, by);
  return clean.replace(assigned, (all, name: string, sign: string) =>
    isSecretName(name) || (sign === '=' && name.toLowerCase() === 'key') ? `${name}${sign}${hidden}` : all,
  );
}

function walk(value: unknown, text: (given: string) => string, seen: Set<object>): unknown {
  if (typeof value === 'string') return text(value);
  if (typeof value !== 'object' || value === null || value instanceof Date) return value;
  // Bytes are never text for a log.
  if (value instanceof Uint8Array) return `[${value.length} bytes]`;
  if (seen.has(value)) return '[again]';
  const inside = new Set([...seen, value]);
  if (value instanceof Error) {
    const { name, message, stack, cause, ...more } = value as Error & Record<string, unknown>;
    return {
      ...(walk(more, text, inside) as object),
      name,
      message: text(message),
      ...(stack === undefined ? {} : { stack: text(stack) }),
      ...(cause === undefined ? {} : { cause: walk(cause, text, inside) }),
    };
  }
  if (Array.isArray(value)) return value.map((item) => walk(item, text, inside));
  if (value instanceof Map) return walk(Object.fromEntries(value), text, inside);
  if (value instanceof Set) return walk([...value], text, inside);
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name,
      isSecretName(name) && item !== null && item !== undefined && typeof item !== 'boolean'
        ? hidden
        : walk(item, text, inside),
    ]),
  );
}

/** For a log line or an audit row: the same value with no credential in it. */
export const redactValue = (value: unknown): unknown => walk(value, redactText, new Set());

export interface Redactor {
  text(text: string): string;
  value(value: unknown): unknown;
  /** Only the values it holds, and nothing by shape: for data that has to stay as it was. */
  exact(text: string): string;
  /** One more, as a token that was just made. */
  hold(value: string): void;
}

/** A shorter value would take out parts of ordinary words. */
const shortestHeld = 6;

/** For the length of one call to a provider: it also knows the credentials of that call. */
export function createRedactor(held: Iterable<string> = []): Redactor {
  let longestFirst: string[] = [];
  const hold = (value: string) => {
    if (value.length < shortestHeld) return;
    // As it stands, in an address, in JSON, and the way HTTP sends a name and a password.
    const forms = [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1), base64(value)];
    longestFirst = [...new Set([...longestFirst, ...forms])].sort((a, b) => b.length - a.length);
  };
  for (const value of held) hold(value);
  const exact = (text: string) => longestFirst.reduce((left, value) => left.replaceAll(value, hidden), text);
  const text = (given: string) => redactText(exact(given));
  return { exact, text, hold, value: (value) => walk(value, text, new Set()) };
}

function base64(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
