/**
 * Portable client-side parser and validator for authenticator secrets (RFC 6238):
 * - Raw Base32 setup keys ("Can't scan it?")
 * - Standard `otpauth://totp/...` URIs
 * - Google Authenticator `otpauth-migration://offline?data=...` protobuf export URIs
 *
 * Errors never echo secret material.
 */

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const base64DecodeTable = new Int16Array(128).fill(-1);
for (let i = 0; i < base64Alphabet.length; i += 1) {
  base64DecodeTable[base64Alphabet.charCodeAt(i)] = i;
}

const algorithms = new Set(['SHA1', 'SHA256', 'SHA512']);

export interface ParsedTotpEntry {
  /** Non-secret label shown in the picker when a migration export holds multiple accounts. */
  readonly label: string;
  readonly issuer: string;
  readonly accountName: string;
  readonly algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  readonly digits: 6 | 7 | 8;
  readonly period: number;
  /** Canonical string ready to seal into the vault (Base32 key or `otpauth://totp/...` URI). */
  readonly value: string;
}

export type ParsedAuthenticatorResult =
  | {
      readonly ok: true;
      readonly source: 'base32' | 'otpauth' | 'migration';
      readonly entries: readonly ParsedTotpEntry[];
    }
  | { readonly ok: false; readonly error: string };

function decodeBase32(text: string): Uint8Array | null {
  const letters = text.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (letters.length === 0) return null;
  let held = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const letter of letters) {
    const value = base32Alphabet.indexOf(letter);
    if (value < 0) return null;
    held = ((held << 5) | value) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xff);
    }
  }
  if (bytes.length < 10) return null;
  return new Uint8Array(bytes);
}

function encodeBase32(bytes: Uint8Array): string {
  let held = 0;
  let bits = 0;
  let out = '';
  for (const byte of bytes) {
    held = (held << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += base32Alphabet[(held >> bits) & 31] ?? '';
    }
  }
  if (bits > 0) {
    out += base32Alphabet[(held << (5 - bits)) & 31] ?? '';
  }
  return out;
}

function decodeBase64Flexible(raw: string): Uint8Array | null {
  let clean = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (clean.length === 0) return null;
  while (clean.length % 4 !== 0) clean += '=';
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let at = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const a = c0 < 128 ? (base64DecodeTable[c0] ?? -1) : -1;
    const b = c1 < 128 ? (base64DecodeTable[c1] ?? -1) : -1;
    const c = c2 === 61 ? 0 : c2 < 128 ? (base64DecodeTable[c2] ?? -1) : -1;
    const d = c3 === 61 ? 0 : c3 < 128 ? (base64DecodeTable[c3] ?? -1) : -1;
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    if (c2 === 61 && (c3 !== 61 || i + 4 !== clean.length)) return null;
    if (c3 === 61 && i + 4 !== clean.length) return null;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    out[at] = (triple >> 16) & 255;
    at += 1;
    if (c2 !== 61) {
      out[at] = (triple >> 8) & 255;
      at += 1;
    }
    if (c3 !== 61) {
      out[at] = triple & 255;
      at += 1;
    }
  }
  return out;
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const byte = bytes[pos] ?? 0;
    pos += 1;
    if (shift >= 35) return null;
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value: result, next: pos };
    shift += 7;
  }
  return null;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function parseOtpParameters(bytes: Uint8Array): ParsedTotpEntry | null {
  let pos = 0;
  let secret: Uint8Array | null = null;
  let name = '';
  let issuer = '';
  let algorithm: ParsedTotpEntry['algorithm'] | null = 'SHA1';
  let digits: ParsedTotpEntry['digits'] = 6;
  let type = 0;

  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (tag === null) return null;
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;

    if (wireType === 2) {
      const length = readVarint(bytes, pos);
      if (length === null || length.next + length.value > bytes.length) return null;
      const slice = bytes.subarray(length.next, length.next + length.value);
      pos = length.next + length.value;
      if (fieldNumber === 1) secret = slice;
      else if (fieldNumber === 2) name = decodeUtf8(slice).trim();
      else if (fieldNumber === 3) issuer = decodeUtf8(slice).trim();
    } else if (wireType === 0) {
      const varint = readVarint(bytes, pos);
      if (varint === null) return null;
      pos = varint.next;
      if (fieldNumber === 4) {
        if (varint.value === 0 || varint.value === 1) algorithm = 'SHA1';
        else if (varint.value === 2) algorithm = 'SHA256';
        else if (varint.value === 3) algorithm = 'SHA512';
        else algorithm = null;
      } else if (fieldNumber === 5) {
        digits = varint.value === 2 ? 8 : 6;
      } else if (fieldNumber === 6) {
        type = varint.value;
      }
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      return null;
    }
    if (pos > bytes.length) return null;
  }

  // Type 1 is HOTP (counter-based); accept TOTP (2) or unspecified (0).
  if (type === 1 || algorithm === null || secret === null || secret.length < 10) return null;
  const secretBase32 = encodeBase32(secret);
  const labelText =
    issuer !== '' && name !== '' && !name.startsWith(`${issuer}:`)
      ? `${issuer}:${name}`
      : name || issuer || 'Account';
  const params = new URLSearchParams({
    secret: secretBase32,
    algorithm,
    digits: String(digits),
    period: '30',
  });
  if (issuer !== '') params.set('issuer', issuer);
  return {
    label: labelText,
    issuer,
    accountName: name,
    algorithm,
    digits,
    period: 30,
    value: `otpauth://totp/${encodeURIComponent(labelText)}?${params.toString()}`,
  };
}

function parseMigrationUri(uri: string): ParsedAuthenticatorResult {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return { ok: false, error: 'This Google Authenticator export link cannot be read.' };
  }
  const encoded = url.searchParams.get('data');
  if (encoded === null || encoded.trim() === '') {
    return { ok: false, error: 'This Google Authenticator export link is missing its data parameter.' };
  }
  const bytes = decodeBase64Flexible(encoded);
  if (bytes === null) {
    return { ok: false, error: 'This Google Authenticator export link could not be decoded.' };
  }
  let pos = 0;
  const entries: ParsedTotpEntry[] = [];
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (tag === null) {
      return { ok: false, error: 'This Google Authenticator export link is corrupted.' };
    }
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;
    if (wireType === 2) {
      const length = readVarint(bytes, pos);
      if (length === null || length.next + length.value > bytes.length) {
        return { ok: false, error: 'This Google Authenticator export link is corrupted.' };
      }
      const slice = bytes.subarray(length.next, length.next + length.value);
      pos = length.next + length.value;
      if (fieldNumber === 1) {
        const entry = parseOtpParameters(slice);
        if (entry !== null) entries.push(entry);
      }
    } else if (wireType === 0) {
      const varint = readVarint(bytes, pos);
      if (varint === null) {
        return { ok: false, error: 'This Google Authenticator export link is corrupted.' };
      }
      pos = varint.next;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      return { ok: false, error: 'This Google Authenticator export link is corrupted.' };
    }
  }
  if (entries.length === 0) {
    return { ok: false, error: 'No supported time-based (TOTP) accounts were found in that export.' };
  }
  return { ok: true, source: 'migration', entries };
}

function parseOtpauthUri(uri: string): ParsedAuthenticatorResult {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return { ok: false, error: 'This otpauth:// link cannot be read.' };
  }
  if (url.host.toLowerCase() !== 'totp') {
    return { ok: false, error: 'Only time-based (TOTP) authenticator links are supported.' };
  }
  const algorithmRaw = (url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
  if (!algorithms.has(algorithmRaw)) {
    return { ok: false, error: 'The authenticator hash method must be SHA1, SHA256, or SHA512.' };
  }
  const digitsRaw = Number(url.searchParams.get('digits') ?? 6);
  if (digitsRaw !== 6 && digitsRaw !== 7 && digitsRaw !== 8) {
    return { ok: false, error: 'Authenticator codes must have 6, 7, or 8 digits.' };
  }
  const periodRaw = Number(url.searchParams.get('period') ?? 30);
  if (!Number.isInteger(periodRaw) || periodRaw < 1 || periodRaw > 300) {
    return {
      ok: false,
      error: 'Authenticator code period must be a whole number between 1 and 300 seconds.',
    };
  }
  const secretRaw = url.searchParams.get('secret') ?? '';
  if (decodeBase32(secretRaw) === null) {
    return { ok: false, error: 'The secret inside the otpauth:// link must be a valid Base32 key.' };
  }
  const decodedPath = (() => {
    try {
      return decodeURIComponent(url.pathname.replace(/^\/+/, '')).trim();
    } catch {
      return url.pathname.replace(/^\/+/, '').trim();
    }
  })();
  const issuer = url.searchParams.get('issuer')?.trim() ?? '';
  const accountName = decodedPath.includes(':')
    ? decodedPath.slice(decodedPath.indexOf(':') + 1).trim()
    : decodedPath;
  const label = decodedPath || issuer || 'Authenticator';
  return {
    ok: true,
    source: 'otpauth',
    entries: [
      {
        label,
        issuer,
        accountName,
        algorithm: algorithmRaw as ParsedTotpEntry['algorithm'],
        digits: digitsRaw,
        period: periodRaw,
        value: uri,
      },
    ],
  };
}

/** Validates raw Base32 setup keys, `otpauth://totp/...` URIs, and Google Authenticator `otpauth-migration://` exports. */
export function parseAuthenticatorInput(raw: string): ParsedAuthenticatorResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      error: 'Enter the Base32 setup key, otpauth:// link, or Google Authenticator export link.',
    };
  }
  if (/^otpauth-migration:/i.test(trimmed)) return parseMigrationUri(trimmed);
  if (/^otpauth:/i.test(trimmed)) return parseOtpauthUri(trimmed);
  if (decodeBase32(trimmed) === null) {
    return {
      ok: false,
      error:
        'Enter a valid Base32 setup key (letters A–Z and digits 2–7, at least 16 characters), or an otpauth:// link.',
    };
  }
  const normalized = trimmed.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  return {
    ok: true,
    source: 'base32',
    entries: [
      {
        label: 'Authenticator key',
        issuer: '',
        accountName: '',
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
        value: normalized,
      },
    ],
  };
}
