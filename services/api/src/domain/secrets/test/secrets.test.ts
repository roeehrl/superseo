import { randomBytes } from 'node:crypto';
import { codonic, tidewater } from '@superseo/testing/world';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SecretDoesNotOpen } from '../envelope.ts';
import { readMasterKeys } from '../keys.ts';
import { rewrapDataKeys } from '../rotation.ts';
import { createSetting, masterKey, newKey, type Setting } from './setting.ts';

let setting: Setting;
beforeAll(async () => {
  setting = await createSetting();
});
afterAll(() => setting.database.drop());

const placeA = { table: 'connection_secrets', id: '00000000-0000-4000-8000-00000000000a' } as const;
const placeB = { ...placeA, id: '00000000-0000-4000-8000-00000000000b' } as const;
const marker = 'marker-refresh-token-7f3a';

const look = <Row>(query: ReturnType<typeof sql<Row>>) =>
  setting.database.owner.transaction(
    { kind: 'job', app: 'app' },
    async (trx) => (await query.execute(trx)).rows,
  );

test('a value opens in its own place, and nothing of it is in the ciphertext', async () => {
  const { secrets, inOrg } = setting;
  const sealed = await inOrg(codonic.id, (call) => secrets.seal(call, placeA, marker));
  expect(sealed.toString('latin1')).not.toContain(marker);
  expect((await inOrg(codonic.id, (call) => secrets.open(call, placeA, sealed))).toString()).toBe(marker);
  const again = await inOrg(codonic.id, (call) => secrets.seal(call, placeA, marker));
  expect(again.equals(sealed)).toBe(false);
});

test('bytes go in and come out as they are', async () => {
  const { secrets, inOrg } = setting;
  const key = randomBytes(32);
  const place = { table: 'browser_profiles', id: placeA.id } as const;
  const wrapped = await inOrg(codonic.id, (call) => secrets.seal(call, place, key));
  expect((await inOrg(codonic.id, (call) => secrets.open(call, place, wrapped))).equals(key)).toBe(true);
});

test('a ciphertext that is moved or changed does not open', async () => {
  const { secrets, inOrg } = setting;
  const sealed = await inOrg(codonic.id, (call) => secrets.seal(call, placeA, marker));
  await inOrg(tidewater.id, (call) => secrets.seal(call, placeA, 'theirs'));
  const open = (orgId: string, place: Parameters<typeof secrets.open>[1], bytes: Buffer) =>
    inOrg(orgId, (call) => secrets.open(call, place, bytes));

  await expect(open(codonic.id, placeB, sealed)).rejects.toThrow(SecretDoesNotOpen);
  await expect(open(codonic.id, { ...placeA, table: 'webhooks' }, sealed)).rejects.toThrow(SecretDoesNotOpen);
  await expect(open(tidewater.id, placeA, sealed)).rejects.toThrow(SecretDoesNotOpen);
  for (const at of [0, 5, 20, sealed.length - 1]) {
    const changed = Buffer.from(sealed);
    changed.writeUInt8(changed.readUInt8(at) ^ 1, at);
    await expect(open(codonic.id, placeA, changed)).rejects.toThrow(SecretDoesNotOpen);
  }
  await expect(open(codonic.id, placeA, Buffer.alloc(3))).rejects.toThrow(SecretDoesNotOpen);
  // An organization's data key is bound to it as well.
  await setting.database.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await sql`update org_keys set wrapped_key = (select wrapped_key from org_keys where org_id = ${codonic.id})
      where org_id = ${tidewater.id}`.execute(trx);
  });
  await expect(open(tidewater.id, placeA, sealed)).rejects.toThrow(SecretDoesNotOpen);
  await setting.database.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await sql`delete from org_keys where org_id = ${tidewater.id}`.execute(trx);
  });
});

test('an organization with no data key has nothing to open, and that is a refusal', async () => {
  const { secrets, inOrg } = setting;
  await expect(
    inOrg(tidewater.id, (call) => secrets.open(call, placeA, Buffer.alloc(40))),
  ).rejects.toMatchObject({ refusal: { reason: 'state', next: { operation: 'connection.list' } } });
});

test('two first secrets at once share one data key', async () => {
  const { secrets, inOrg } = setting;
  const places = [placeA, placeB];
  const made = await Promise.all(
    places.map((place) => inOrg(tidewater.id, (call) => secrets.seal(call, place, marker))),
  );
  for (const [index, place] of places.entries()) {
    const opened = await inOrg(tidewater.id, (call) => secrets.open(call, place, made[index] as Buffer));
    expect(opened.toString()).toBe(marker);
  }
});

test('a call with no organization has no data key', async () => {
  const { secrets, inOrg } = setting;
  await expect(inOrg(null, (call) => secrets.seal(call, placeA, marker))).rejects.toThrow('no organization');
});

test('the key of a model provider is written by the admin app, used by the main one, and kept no longer', async () => {
  const { secrets, inOrg, asPlatform, build } = setting;
  const place = { table: 'provider_keys', key: 'anthropic' } as const;
  await expect(asPlatform((call) => secrets.setPlatformSecret(call, place, 'x'))).rejects.toMatchObject({
    refusal: { reason: 'not_found' },
  });
  await build.row('ai_providers', { key: 'anthropic', name: 'Anthropic' });
  expect(await inOrg(null, (call) => secrets.openProviderKey(call, 'anthropic'))).toBeNull();
  const first = await asPlatform((call) => secrets.setPlatformSecret(call, place, 'key-one'));
  expect(await inOrg(null, (call) => secrets.openProviderKey(call, 'anthropic'))).toBe('key-one');
  const second = await asPlatform((call) => secrets.setPlatformSecret(call, place, 'key-two'));
  expect(second.id).not.toBe(first.id);
  expect(await inOrg(null, (call) => secrets.openProviderKey(call, 'anthropic'))).toBe('key-two');

  const [row] = await look(sql<{ last_used_at: Date; text: string }>`
    select last_used_at, encode(ciphertext, 'escape') as text from provider_keys`);
  expect(row?.last_used_at).toEqual(setting.clock.now());
  expect(row?.text).not.toContain('key-two');
  await expect(asPlatform((call) => secrets.openProviderKey(call, 'anthropic'))).rejects.toThrow(
    'permission denied',
  );
  await expect(inOrg(null, (call) => secrets.setPlatformSecret(call, place, 'x'))).rejects.toThrow(
    'Only the admin app',
  );
});

test('an app credential that is replaced works for 24 hours more', async () => {
  const { secrets, inOrg, asPlatform, build, clock } = setting;
  await build.row('provider_apps', { provider: 'github', name: 'GitHub App' });
  const read = () => inOrg(null, (call) => secrets.openPlatformApp(call, { provider: 'github' }));
  const set = (value: string) =>
    asPlatform((call) => secrets.setPlatformSecret(call, { table: 'provider_apps', key: 'github' }, value));

  expect(await read()).toMatchObject({ credential: null, previous: null, is_enabled: true });
  await set('app-one');
  expect(await read()).toMatchObject({ credential: 'app-one', previous: null });
  await set('app-two');
  expect(await read()).toMatchObject({ credential: 'app-two', previous: 'app-one' });
  await clock.advance(24 * 3_600_000);
  expect(await read()).toMatchObject({ credential: 'app-two', previous: null });
  await expect(
    asPlatform((call) => secrets.setPlatformSecret(call, { table: 'provider_apps', key: 'nobody' }, 'x')),
  ).rejects.toMatchObject({ refusal: { reason: 'not_found' } });
});

test('an app that is registered on a new server stays the first one', async () => {
  const { secrets, inOrg } = setting;
  const app = { provider: 'mastodon', host: 'social.example', name: 'SuperSEO on social.example' };
  const add = (value: string) => inOrg(codonic.id, (call) => secrets.addPlatformAppHost(call, app, value));
  expect(await add('one')).toBe(true);
  expect(await add('two')).toBe(false);
  expect(await inOrg(codonic.id, (call) => secrets.openPlatformApp(call, app))).toMatchObject({
    credential: 'one',
  });
  expect(
    await inOrg(null, (call) => secrets.openPlatformApp(call, { ...app, host: 'other.example' })),
  ).toBeNull();
});

test('the yearly change of the master key wraps every data key again and encrypts no secret again', async () => {
  const { secrets, inOrg, asPlatform, database, withMaster } = setting;
  await asPlatform((call) =>
    secrets.setPlatformSecret(call, { table: 'provider_apps', key: 'github' }, 'app-three'),
  );
  const sealed = await inOrg(codonic.id, (call) => secrets.seal(call, placeA, marker));
  const ciphertexts = () => look(sql`select ciphertext, previous_ciphertext from provider_apps order by id`);
  const before = await ciphertexts();

  const next = newKey();
  const during = withMaster(next, masterKey);
  const keys = readMasterKeys(`${next}\n${masterKey}\n`);
  // With both lines in the file everything opens before, while and after the keys are wrapped again.
  const opens = async (by: typeof secrets) => {
    expect((await inOrg(codonic.id, (call) => by.open(call, placeA, sealed))).toString()).toBe(marker);
    expect(await inOrg(null, (call) => by.openProviderKey(call, 'anthropic'))).toBe('key-two');
    expect(await inOrg(null, (call) => by.openPlatformApp(call, { provider: 'github' }))).toMatchObject({
      credential: 'app-three',
      previous: 'app-two',
    });
  };
  await opens(during);
  // Two organizations. One model key, the GitHub app with the credential before it, one Mastodon server.
  const parts = { api: database.api, system: database.system, keys };
  expect(await rewrapDataKeys(parts)).toEqual({ organizations: 2, platform: 4, left: 0 });
  await opens(during);
  expect(await rewrapDataKeys(parts)).toEqual({ organizations: 0, platform: 0, left: 0 });
  await opens(withMaster(next));
  expect(await ciphertexts()).toEqual(before);
  await expect(opens(secrets)).rejects.toThrow('which MASTER_KEY_FILE does not have');
});

test('a file of keys that is wrong stops the start and is not repeated', () => {
  const tooShort = Buffer.from('short').toString('base64');
  for (const text of ['', tooShort, `${masterKey}\n${tooShort}`, `${masterKey}\n${masterKey}`]) {
    let message = '';
    try {
      readMasterKeys(text);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('MASTER_KEY_FILE');
    expect(message).not.toContain(tooShort);
    expect(message).not.toContain(masterKey);
  }
});
