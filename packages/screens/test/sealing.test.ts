import { openBox, readSealingKey } from '@superseo/sealing';
import { describe, expect, it } from 'vitest';
import { sealVaultValue } from '../src/sealing/index.ts';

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
});
