import { expect, test } from 'vitest';
import * as published from '../src/index.ts';
import { primitives as portable } from '../src/primitives/portable.ts';
import { primitives as webCrypto } from '../src/primitives/web-crypto.ts';
import { BoxDoesNotOpen, createSealedBoxes, type SealedFor, sealedToKeyId } from '../src/sealed-box.ts';

const sides = { 'web crypto': createSealedBoxes(webCrypto), portable: createSealedBoxes(portable) };
const pairs = Object.entries(sides).flatMap(([from, sealer]) =>
  Object.entries(sides).map(([to, opener]) => [`${from} to ${to}`, sealer, opener] as const),
);

const secret = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const what: SealedFor = {
  org_id: '0198c000-0000-7000-8000-000000000001',
  account_id: '0198c000-0000-7000-8000-000000000002',
  kind: 'password',
  origin: 'https://dev.to',
};
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

/** Boxes that the broker's own code of chapter 24 section 8 made, with the key pair of `secret`. */
const recorded = {
  public_key: '07a37cbc142093c8b755dc1b10e86cb426374ad16aa853ed0bdfc0b2b86d1c7c',
  key_id: 'aaa8fff703b50b22',
  password:
    '01aaa8fff703b50b227d86ee388356c4cd92167dd7f0d94b730e0508fce71bee011fd0501510217a4338955dda1155cf301498c3b07ae1ce2698aada8abdf4b77079507f01febc27f1b641a0989000ac',
  totp_seed:
    '01aaa8fff703b50b229c998e7f195e6a8991a07187a416063f7c8ab67cb4f44f5f22d958fdaa446d07b2fa296f9924ba3deb08d05ff56fc972c80498099ca3ac58c91ed783bb1d53508eee50d3dd78704c030866e5',
};

test.each(Object.entries(sides))('%s opens the boxes that the broker sealed', async (_name, boxes) => {
  const pair = await boxes.readSealingKey(secret);
  expect(hex(pair.publicKey)).toBe(recorded.public_key);
  expect(await boxes.sealingKeyId(pair.publicKey)).toBe(recorded.key_id);
  expect(await boxes.openBox(pair, Buffer.from(recorded.password, 'hex'), what)).toBe('pässword 1');
  const seed = Buffer.from(recorded.totp_seed, 'hex');
  expect(await boxes.openBox(pair, seed, { ...what, kind: 'totp_seed' })).toBe('JBSWY3DPEHPK3PXP');
});

test.each(pairs)(
  '%s: only the place it was sealed to opens it, and only for what it was',
  async (_name, sealer, opener) => {
    const pair = await opener.readSealingKey(secret);
    const other = await opener.readSealingKey(new Uint8Array(32).fill(7));
    const box = await sealer.sealTo(pair.publicKey, 'pässword 1', what);

    expect(sealedToKeyId(box)).toBe(recorded.key_id);
    expect(await opener.openBox(pair, box, what)).toBe('pässword 1');
    await expect(opener.openBox(other, box, what)).rejects.toThrow(BoxDoesNotOpen);
    for (const moved of [
      { org_id: '0198c000-0000-7000-8000-000000000009' },
      { account_id: '0198c000-0000-7000-8000-000000000009' },
      { kind: 'totp_seed' as const },
      { origin: 'https://dev.to.example' },
    ])
      await expect(opener.openBox(pair, box, { ...what, ...moved })).rejects.toThrow(BoxDoesNotOpen);
    for (const at of [9, 45, box.length - 1]) {
      const changed = Uint8Array.from(box, (byte, index) => (index === at ? byte ^ 1 : byte));
      await expect(opener.openBox(pair, changed, what)).rejects.toThrow(BoxDoesNotOpen);
    }
  },
);

test.each(Object.entries(sides))(
  '%s seals the same value into another box each time',
  async (_name, boxes) => {
    const { publicKey } = await boxes.readSealingKey(secret);
    const [one, two] = [await boxes.sealTo(publicKey, 'x', what), await boxes.sealTo(publicKey, 'x', what)];
    expect(hex(one)).not.toBe(hex(two));
    await expect(boxes.sealTo(publicKey, '', what)).rejects.toThrow('nothing to seal');
    await expect(boxes.readSealingKey(new Uint8Array(31))).rejects.toThrow('32 bytes');
  },
);

test('a value in the clear is no box', () => {
  expect(sealedToKeyId(Buffer.from('a password in the clear'))).toBeNull();
  expect(sealedToKeyId(Buffer.alloc(200))).toBeNull();
});

test('the package gives what this machine has', async () => {
  const pair = await published.readSealingKey(secret);
  expect(await published.openBox(pair, await published.sealTo(pair.publicKey, 'x', what), what)).toBe('x');
});
