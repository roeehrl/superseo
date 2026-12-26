import { randomBytes } from 'node:crypto';
import { buildVenue } from '@superseo/testing/builders/venue';
import { codonic, people, tidewater } from '@superseo/testing/world';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestApp } from '../../../testing.ts';
import { openBox, readSealingKey, type SealingKeyPair, sealingKeyId, sealTo } from '../broker/index.ts';
import type { Secrets } from '../secrets.ts';
import {
  listVaultEntries,
  markVaultEntryUsed,
  removeVaultEntry,
  saveVaultEntry,
  sealedEntriesForSession,
  type VaultKind,
} from '../vault.ts';
import { createSetting, masterKey, passKey, type Setting } from './setting.ts';

let setting: Setting;
let accountId: string;
let broker: SealingKeyPair;
beforeAll(async () => {
  setting = await createSetting();
  const { build } = setting;
  const venue = await buildVenue(build);
  const row = await build.row('accounts', {
    org_id: codonic.id,
    venue_id: venue.id,
    handle: 'dana@codonic.dev',
  });
  accountId = row.id;
  broker = await readSealingKey(randomBytes(32));
});
afterAll(() => setting.database.drop());

const origin = 'https://site.example';
async function entry(value: string, kind: VaultKind, more: { runner_id?: string; to?: SealingKeyPair } = {}) {
  const { runner_id = null, to = broker } = more;
  const box = await sealTo(to.publicKey, value, {
    org_id: codonic.id,
    account_id: accountId,
    kind,
    origin,
  });
  return {
    account_id: accountId,
    kind,
    label: `The ${kind}`,
    origin,
    runner_id,
    sealed: Buffer.from(box).toString('base64'),
    key_ids: [await sealingKeyId(to.publicKey)],
  };
}

test('an entry goes in sealed, is listed by its label, and is opened by the broker alone', async () => {
  const { asAdmin, inOrg, clock } = setting;
  const password = await entry('marker-password', 'password');
  const seed = await entry('GEZDGNBVGY3TQOJQ', 'totp_seed');
  const saved = await asAdmin((call) => saveVaultEntry(call, password));
  await asAdmin((call) => saveVaultEntry(call, seed));
  expect(saved).toEqual({
    relay: null,
    facts: {
      id: saved.facts.id,
      account_id: accountId,
      place: 'cloud',
      runner_id: null,
      kind: 'password',
      label: 'The password',
      origin,
      set_at: clock.now(),
      set_by: people.omar.membershipId,
      last_used_at: null,
    },
  });
  const listed = await inOrg(codonic.id, (call) => listVaultEntries(call, { account_id: accountId }));
  expect(listed.map(({ kind }) => kind)).toEqual(['password', 'totp_seed']);
  expect(JSON.stringify(listed)).not.toContain(password.sealed.slice(0, 20));
  expect(await inOrg(tidewater.id, (call) => listVaultEntries(call))).toEqual([]);

  const boxes = await inOrg(codonic.id, (call) => sealedEntriesForSession(call, accountId));
  const box = boxes.find(({ kind }) => kind === 'password');
  expect(box?.sealed.toString('latin1')).not.toContain('marker-password');
  const what = { org_id: codonic.id, account_id: accountId, kind: 'password', origin } as const;
  expect(await openBox(broker, box?.sealed ?? Buffer.alloc(0), what)).toBe('marker-password');
  await inOrg(codonic.id, (call) => markVaultEntryUsed(call, saved.facts.id));
  const [used] = await inOrg(codonic.id, (call) => listVaultEntries(call));
  expect(used?.last_used_at).toEqual(clock.now());
});

test('a new value takes the place of the old one, and removing deletes it', async () => {
  const { asAdmin, inOrg } = setting;
  const { facts } = await asAdmin(async (call) => saveVaultEntry(call, await entry('new', 'password')));
  expect(facts.last_used_at).toBeNull();
  const list = () => inOrg(codonic.id, (call) => listVaultEntries(call));
  expect(await list()).toHaveLength(2);
  await expect(inOrg(tidewater.id, (call) => removeVaultEntry(call, facts.id))).rejects.toMatchObject({
    refusal: { reason: 'not_found' },
  });
  await asAdmin((call) => removeVaultEntry(call, facts.id));
  expect((await list()).map(({ kind }) => kind)).toEqual(['totp_seed']);
});

test('of an entry for a runner the platform keeps the label, and hands the box on', async () => {
  const { asAdmin, inOrg, build } = setting;
  const runner = await build.row('runners', {
    org_id: codonic.id,
    label: 'Mac mini, office',
    state: 'enrolled',
    enrolled_at: build.at(),
    public_key: randomBytes(32),
  });
  const mac = await readSealingKey(randomBytes(32));
  const given = await entry('on the runner', 'password', { runner_id: runner.id, to: mac });
  const { facts, relay } = await asAdmin((call) => saveVaultEntry(call, given));
  expect(relay?.toString('base64')).toBe(given.sealed);
  const row = await setting.database.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('vault_entries').selectAll().where('id', '=', facts.id).executeTakeFirstOrThrow(),
  );
  expect(row).toMatchObject({ place: 'runner', sealed_value: null });
  const boxes = await inOrg(codonic.id, (call) => sealedEntriesForSession(call, accountId));
  expect(boxes.map(({ kind }) => kind)).toEqual(['totp_seed']);
});

test('a value that was not sealed for this place is refused and not repeated', async () => {
  const { asAdmin } = setting;
  const good = await entry('secret', 'password');
  const clear = Buffer.from('a password in the clear, as long as it takes to be a box, and longer still');
  for (const wrong of [
    { ...good, sealed: clear.toString('base64') },
    { ...good, key_ids: ['0011223344556677'] },
    { ...good, sealed: '' },
  ]) {
    const error = await asAdmin((call) => saveVaultEntry(call, wrong)).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ refusal: { reason: 'invalid', field: 'sealed' } });
    expect(JSON.stringify(error)).not.toContain(wrong.sealed || 'in the clear');
  }
  for (const wrong of ['http://site.example', 'https://site.example/login', 'site.example']) {
    await expect(asAdmin((call) => saveVaultEntry(call, { ...good, origin: wrong }))).rejects.toMatchObject({
      refusal: { reason: 'invalid', field: 'origin' },
    });
  }
});

test('a server gets the port from its two files, and does not start with a wrong one', async () => {
  const app = await createTestApp({
    secrets: { MASTER_KEY_FILE: masterKey, PASS_SIGNING_KEY_FILE: passKey },
  });
  const secrets = app.main.api.ports.secrets as Secrets;
  expect(secrets.passPublicKeys()).toEqual(setting.secrets.passPublicKeys());
  await app.close();
  await expect(createTestApp({ secrets: { MASTER_KEY_FILE: 'no key at all' } })).rejects.toThrow(
    'MASTER_KEY_FILE',
  );
});
