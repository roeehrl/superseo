/**
 * A signed token made from a private key: how App Store Connect, a Google service account and the GitHub
 * App prove who calls. Use it inside `context.mint`, so that one is made for its time and not for a call.
 */
import { createPrivateKey, sign } from 'node:crypto';

export interface JwtToSign {
  readonly algorithm: 'ES256' | 'RS256';
  /** The private key in PEM, as the provider's file has it. */
  readonly private_key: string;
  readonly key_id?: string;
  readonly claims: Readonly<Record<string, unknown>>;
}

const pemEnvelope = /^(-----BEGIN [A-Z0-9 ]+-----)([\s\S]+?)(-----END [A-Z0-9 ]+-----)$/;

/**
 * Normalizes PEM private keys pasted through forms or environment variables: converts literal `\n`
 * escapes to real newlines and re-wraps single-line or stripped base64 bodies into 64-character lines.
 */
export function normalizePem(raw: string): string {
  const normalized = raw.trim().replaceAll('\\r\\n', '\n').replaceAll('\\n', '\n').replaceAll(/\r\n?/g, '\n');
  const match = pemEnvelope.exec(normalized);
  if (match === null) return normalized;
  const [, header = '', body = '', footer = ''] = match;
  const compact = body.replaceAll(/\s+/g, '');
  if (compact === '') return normalized;
  const lines = compact.match(/.{1,64}/g) ?? [];
  return `${header}\n${lines.join('\n')}\n${footer}\n`;
}

/** Its errors do not repeat the key. */
export function signJwt({ algorithm, private_key, key_id, claims }: JwtToSign): string {
  let key: ReturnType<typeof createPrivateKey>;
  try {
    key = createPrivateKey(normalizePem(private_key));
  } catch {
    throw new Error('The private key cannot be read');
  }
  const wanted = algorithm === 'ES256' ? 'ec' : 'rsa';
  if (key.asymmetricKeyType !== wanted) throw new Error(`The private key is not one for ${algorithm}`);
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const head = { alg: algorithm, typ: 'JWT', ...(key_id === undefined ? {} : { kid: key_id }) };
  const signed = `${part(head)}.${part(claims)}`;
  // JOSE wants the two numbers of an ECDSA signature side by side, and not in DER.
  const signature = sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' });
  return `${signed}.${signature.toString('base64url')}`;
}
