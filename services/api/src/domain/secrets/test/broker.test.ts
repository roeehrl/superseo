import { randomBytes } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { expect, test } from 'vitest';
import {
  type AuthenticatorSecret,
  AuthenticatorSecretError,
  authenticatorCode,
  BoxDoesNotOpen,
  createPassGate,
  openBox,
  PassRefused,
  readAuthenticatorSecret,
  readSealingKey,
  type SealedFor,
  sealedToKeyId,
  sealingKeyId,
  sealTo,
} from '../broker/index.ts';
import { readPassKeys } from '../keys.ts';
import { createPassSigner } from '../passes.ts';
import { newKey, passKey } from './setting.ts';

// ------------------------------------------------------------------------------------------ authenticator

/** The secrets and the codes of RFC 6238, appendix B. */
const rfc = (algorithm: AuthenticatorSecret['algorithm'], length: number): AuthenticatorSecret => ({
  key: Buffer.from('1234567890'.repeat(7).slice(0, length)),
  algorithm,
  digits: 8,
  period_seconds: 30,
});
test.each([
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
])('the codes of RFC 6238 at %i', (seconds, sha1, sha256, sha512) => {
  const at = new Date(seconds * 1000);
  expect(authenticatorCode(rfc('SHA1', 20), at).code).toBe(sha1);
  expect(authenticatorCode(rfc('SHA256', 32), at).code).toBe(sha256);
  expect(authenticatorCode(rfc('SHA512', 64), at).code).toBe(sha512);
});

test('a secret is read as a site shows it, and says when its code changes', () => {
  const letters = 'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ';
  const plain = readAuthenticatorSecret(letters.toLowerCase());
  expect(authenticatorCode(plain, new Date(59_000))).toEqual({
    code: '287082',
    changes_at: new Date(60_000),
  });
  const uri = readAuthenticatorSecret(
    `otpauth://totp/Site:dana?secret=${letters.replaceAll(' ', '')}&issuer=Site&digits=8&period=60`,
  );
  expect(uri).toMatchObject({ digits: 8, period_seconds: 60, algorithm: 'SHA1' });
  expect(uri.key.equals(plain.key)).toBe(true);
});

test('what is no authenticator secret is refused without being repeated', () => {
  for (const text of [
    'hunter2-password!',
    'GEZD',
    '',
    'otpauth://hotp/x?secret=GEZDGNBVGY3TQOJQ&counter=1',
    'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&digits=99',
    'otpauth://totp/x?secret=GEZDGNBVGY3TQOJQ&algorithm=MD5',
  ]) {
    let caught: unknown;
    try {
      readAuthenticatorSecret(text);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AuthenticatorSecretError);
    if (text !== '') expect(String(caught)).not.toContain(text);
  }
});

// --------------------------------------------------------------------------------------------- sealed box

const what: SealedFor = {
  org_id: 'org',
  account_id: 'account',
  kind: 'password',
  origin: 'https://site.example',
};

test('only the place that a value was sealed to opens it, and only for what it was sealed for', async () => {
  const broker = await readSealingKey(randomBytes(32));
  const runner = await readSealingKey(randomBytes(32));
  const box = await sealTo(broker.publicKey, 'pässword 1', what);
  expect(Buffer.from(box).toString('latin1')).not.toContain('ssword');
  expect(sealedToKeyId(box)).toBe(await sealingKeyId(broker.publicKey));
  expect(await openBox(broker, box, what)).toBe('pässword 1');

  await expect(openBox(runner, box, what)).rejects.toThrow(BoxDoesNotOpen);
  for (const other of [
    { org_id: 'other' },
    { account_id: 'other' },
    { kind: 'totp_seed' as const },
    { origin: 'https://site.example.evil.example' },
  ]) {
    await expect(openBox(broker, box, { ...what, ...other })).rejects.toThrow(BoxDoesNotOpen);
  }
  const changed = new Uint8Array(box);
  changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
  await expect(openBox(broker, changed, what)).rejects.toThrow(BoxDoesNotOpen);
  expect(sealedToKeyId(Buffer.from('a password in the clear'))).toBeNull();
});

test('the same file gives the same key pair', async () => {
  const secret = randomBytes(32);
  const box = await sealTo((await readSealingKey(secret)).publicKey, 'x', what);
  expect(await openBox(await readSealingKey(secret), box, what)).toBe('x');
});

// ------------------------------------------------------------------------------------------------- passes

function createPasses() {
  const clock = createTestClock();
  const ids = createTestIds();
  const next = newKey();
  const signer = (...lines: string[]) =>
    createPassSigner({ keys: readPassKeys(lines.join('\n')), clock, ids });
  const now = signer(passKey);
  let trusted = now.passPublicKeys();
  const gate = createPassGate({ keys: () => trusted, clock });
  return {
    clock,
    now,
    next: signer(next, passKey),
    gate,
    trust(keys: typeof trusted) {
      trusted = keys;
    },
    problem(pass: string): string {
      try {
        gate.accept(pass);
        return 'none';
      } catch (error) {
        if (error instanceof PassRefused) return error.problem;
        throw error;
      }
    },
  };
}
const claims = { session_id: 's-1', account_id: 'a-1', allow_list: ['https://site.example'] };

test('a pass is good once, for its time, and names its key', async () => {
  const { now, gate, problem, clock } = createPasses();
  const pass = await now.signPass(claims, 60);
  expect(gate.accept(pass)).toMatchObject(claims);
  expect(problem(pass)).toBe('used');
  const late = await now.signPass(claims, 60);
  await clock.advance(60_000);
  expect(problem(late)).toBe('expired');
  const [{ id } = { id: '' }] = now.passPublicKeys();
  expect(JSON.parse(Buffer.from(pass.split('.')[0] ?? '', 'base64url').toString())).toEqual({
    alg: 'EdDSA',
    typ: 'superseo-pass',
    kid: id,
  });
  await expect(now.signPass(claims, 61)).rejects.toThrow('1 to 60 seconds');
  await expect(now.signPass({ exp: 9e9 }, 60)).rejects.toThrow('its own exp');
});

test('a pass that somebody changed or made up is refused', async () => {
  const { now, next, problem } = createPasses();
  const [head, body, signature] = (await now.signPass(claims, 60)).split('.');
  const wider = Buffer.from(JSON.stringify({ ...claims, allow_list: ['https://bank.example'] }));
  expect(problem(`${head}.${wider.toString('base64url')}.${signature}`)).toBe('bad_signature');
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'superseo-pass' })).toString('base64url');
  expect(problem(`${none}.${body}.`)).toBe('malformed');
  expect(problem('rubbish')).toBe('malformed');
  expect(problem(await next.signPass(claims, 60))).toBe('unknown_key');
});

test('while the signing key is changed two keys are valid, and no session fails', async () => {
  const { now, next, trust, gate, problem } = createPasses();
  trust(next.passPublicKeys());
  gate.accept(await now.signPass(claims, 60));
  gate.accept(await next.signPass(claims, 60));
  trust(next.passPublicKeys().slice(0, 1));
  expect(problem(await now.signPass(claims, 60))).toBe('unknown_key');
});

test('a broker that starts again accepts no pass from before', async () => {
  const { now, clock, trust, gate } = createPasses();
  trust(now.passPublicKeys());
  const pass = await now.signPass(claims, 60);
  gate.accept(pass);
  await clock.advance(2_000);
  const restarted = createPassGate({ keys: () => now.passPublicKeys(), clock });
  expect(() => restarted.accept(pass)).toThrow('used');
  restarted.accept(await now.signPass(claims, 60));
});
