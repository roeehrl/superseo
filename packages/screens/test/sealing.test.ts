import { openBox, readSealingKey } from '@superseo/sealing';
import { describe, expect, it } from 'vitest';
import { packSignIn, parseAuthenticatorInput, sealVaultValue } from '../src/sealing/index.ts';

function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let n = value;
  while (n >= 0x80) {
    bytes.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  bytes.push(n);
  return bytes;
}

function encodeFieldBytes(fieldNumber: number, data: Uint8Array): number[] {
  return [...encodeVarint((fieldNumber << 3) | 2), ...encodeVarint(data.length), ...data];
}

function encodeFieldVarint(fieldNumber: number, value: number): number[] {
  return [...encodeVarint((fieldNumber << 3) | 0), ...encodeVarint(value)];
}

function buildMigrationUri(
  entries: readonly {
    secret: Uint8Array;
    name: string;
    issuer: string;
    algorithm?: number;
    digits?: number;
    type?: number;
  }[],
): string {
  const encoder = new TextEncoder();
  const payload: number[] = [];
  for (const entry of entries) {
    const params = [
      ...encodeFieldBytes(1, entry.secret),
      ...encodeFieldBytes(2, encoder.encode(entry.name)),
      ...encodeFieldBytes(3, encoder.encode(entry.issuer)),
      ...(entry.algorithm === undefined ? [] : encodeFieldVarint(4, entry.algorithm)),
      ...(entry.digits === undefined ? [] : encodeFieldVarint(5, entry.digits)),
      ...(entry.type === undefined ? [] : encodeFieldVarint(6, entry.type)),
    ];
    payload.push(...encodeFieldBytes(1, Uint8Array.from(params)));
  }
  return `otpauth-migration://offline?data=${encodeURIComponent(Buffer.from(payload).toString('base64'))}`;
}

describe('sealing helper', () => {
  it('seals vault values with base64 matching @superseo/sealing', async () => {
    const secret = new Uint8Array(32).fill(7);
    const pair = await readSealingKey(secret);
    const pubBase64 = Buffer.from(pair.publicKey).toString('base64');
    const what = {
      org_id: '00000000-0000-4000-8000-000000000001',
      account_id: '00000000-0000-4000-8000-000000000002',
      kind: 'password' as const,
      origin: 'https://example.com',
    };
    const sealed = await sealVaultValue(pubBase64, 'correct horse battery staple', what);
    const opened = await openBox(pair, Uint8Array.from(Buffer.from(sealed, 'base64')), what);
    expect(opened).toBe('correct horse battery staple');
  });

  it('rejects bad base64 or wrong key length', async () => {
    const what = {
      org_id: '00000000-0000-4000-8000-000000000001',
      account_id: '00000000-0000-4000-8000-000000000002',
      kind: 'totp_seed' as const,
      origin: 'https://example.com',
    };
    await expect(sealVaultValue('not-base64!', 'secret', what)).rejects.toThrow();
    await expect(sealVaultValue(Buffer.alloc(16).toString('base64'), 'secret', what)).rejects.toThrow(
      '32 bytes',
    );
  });

  it('packs sign-in username and password matching browser-protocol format', () => {
    expect(packSignIn({ name: ' andy@codonic.dev ', password: 'pw!' })).toBe(
      'superseo-sign-in:{"v":1,"name":"andy@codonic.dev","password":"pw!"}',
    );
    expect(packSignIn({ name: '   ', password: 'pw!' })).toBe(
      'superseo-sign-in:{"v":1,"name":null,"password":"pw!"}',
    );
    expect(() => packSignIn({ name: 'a', password: '' })).toThrow(/length/i);
  });

  it('validates Base32, otpauth://totp, and Google Authenticator migration exports', () => {
    const raw = parseAuthenticatorInput('jbsw y3dp-ehpk 3pxp');
    expect(raw).toMatchObject({
      ok: true,
      source: 'base32',
      entries: [{ digits: 6, period: 30, algorithm: 'SHA1', value: 'JBSWY3DPEHPK3PXP' }],
    });

    const uri =
      'otpauth://totp/Codonic:andy%40codonic.dev?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60&issuer=Codonic';
    const parsedUri = parseAuthenticatorInput(uri);
    expect(parsedUri).toMatchObject({
      ok: true,
      source: 'otpauth',
      entries: [
        {
          issuer: 'Codonic',
          accountName: 'andy@codonic.dev',
          algorithm: 'SHA256',
          digits: 8,
          period: 60,
          value: uri,
        },
      ],
    });

    const secretA = Uint8Array.from(Buffer.from('1234567890123456'));
    const secretB = Uint8Array.from(Buffer.from('ABCDEFGHIJKLMNOP'));
    const migration = buildMigrationUri([
      { secret: secretA, name: 'skip-hotp@codonic.dev', issuer: 'Skip', type: 1 },
      { secret: secretA, name: 'andy@codonic.dev', issuer: 'Google', type: 2, algorithm: 1, digits: 1 },
      { secret: secretB, name: 'u/codonic', issuer: 'Reddit', type: 2, algorithm: 2, digits: 2 },
    ]);
    const parsedMigration = parseAuthenticatorInput(migration);
    expect(parsedMigration.ok).toBe(true);
    if (parsedMigration.ok) {
      expect(parsedMigration.source).toBe('migration');
      expect(parsedMigration.entries).toHaveLength(2);
      expect(parsedMigration.entries[0]).toMatchObject({
        label: 'Google:andy@codonic.dev',
        algorithm: 'SHA1',
        digits: 6,
      });
      expect(parsedMigration.entries[1]).toMatchObject({
        label: 'Reddit:u/codonic',
        algorithm: 'SHA256',
        digits: 8,
      });
      expect(parsedMigration.entries[0]?.value).toMatch(/^otpauth:\/\/totp\//);
    }

    expect(parseAuthenticatorInput('short').ok).toBe(false);
    expect(parseAuthenticatorInput('otpauth://hotp/Test?secret=JBSWY3DPEHPK3PXP').ok).toBe(false);
    expect(parseAuthenticatorInput('otpauth-migration://offline?data=!!!').ok).toBe(false);
  });
});
