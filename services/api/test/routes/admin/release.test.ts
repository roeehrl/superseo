import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import { signedKeyText, signedReleaseText } from '@superseo/api-contract/ops/admin/release';
import { newIdentityKey, signText } from '@superseo/browser-protocol';
import { buildRunner } from '@superseo/testing/builders/connections_browser';
import { buildPlatformSetting, buildRelease } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

const hour = 3_600_000;
const missing = '00000000-0000-4000-8000-000000000001';
const digest = `sha256:${'7b'.repeat(32)}`;
let app: TestApp;
const at = (hours: number) => new Date(app.clock.now().getTime() + hours * hour);
const made: Record<string, string> = {};

beforeAll(async () => {
  app = await createTestApp();
  const add = async (name: string, values: Parameters<typeof buildRelease>[1]) => {
    made[name] = (await buildRelease(app.build, values)).id;
  };
  await add('server1', { version: '1.0.0', released_at: at(-5) });
  await add('server2', { version: '1.1.0', released_at: at(-4) });
  await add('back', { version: '1.0.0', released_at: at(-3), is_rollback: true });
  await add('web', { kind: 'web', version: '3', released_at: at(-2) });
  const runner = { kind: 'runner', signature: 'c2lnbmVk', signing_key_id: 'rk-1', state: 'offered' } as const;
  await add('runner9', { ...runner, version: '0.9.9', channel: 'stable', released_at: at(-1) });
  await add('runner10', { ...runner, version: '0.9.10', channel: 'stable', released_at: at(-1.5) });
  await add('early', { ...runner, version: '0.9.11', channel: 'early', released_at: at(-0.5) });
  await add('withdrawn', {
    ...runner,
    version: '0.9.12',
    channel: 'stable',
    released_at: at(-0.4),
    state: 'withdrawn',
    withdrawn_at: at(-0.2),
    withdrawn_by: staff.admin.identityId,
  });
  const on = { org_id: codonic.id, version: '0.9.10' };
  await buildRunner(app.build, { ...on, state: 'enrolled' });
  await buildRunner(app.build, { ...on, state: 'revoked' });
});
afterAll(() => app.close());

const names = (rows: { id: string }[]) =>
  rows.map(({ id }) => Object.keys(made).find((name) => made[name] === id));

describe('release.list', () => {
  test('has the newest first, with what is live, rolled back or withdrawn', async () => {
    const { items, live } = await app.staff.support.ok('release.list', {});
    expect(names(items)).toEqual([
      'withdrawn',
      'early',
      'runner9',
      'runner10',
      'web',
      'back',
      'server2',
      'server1',
    ]);
    expect(items.map(({ standing }) => standing)).toEqual([
      'withdrawn',
      'offered',
      'offered',
      'offered',
      'live',
      'live',
      'rolled_back',
      'earlier',
    ]);
    expect(items[0]?.runner).toMatchObject({ withdrawn_by: staff.admin.email, runners: 0 });
    expect(items[3]?.runner).toMatchObject({ channel: 'stable', signing_key_id: 'rk-1', runners: 1 });
    expect(items[4]?.runner).toBeNull();
    expect(names(live).sort()).toEqual(['back', 'runner10', 'web']);
  });

  test('takes kinds and a moment, and comes in pages', async () => {
    const servers = await app.staff.support.ok('release.list', { kinds: ['server'], limit: 2 });
    expect(names(servers.items)).toEqual(['back', 'server2']);
    const rest = await app.staff.support.ok('release.list', {
      kinds: ['server'],
      cursor: servers.next_cursor ?? '',
    });
    expect(names(rest.items)).toEqual(['server1']);
    // What is live is said whatever the filter leaves.
    expect(rest).toMatchObject({ next_cursor: null, live: servers.live });
    const since = await app.staff.support.ok('release.list', { since: at(-1).toISOString() });
    expect(names(since.items)).toEqual(['withdrawn', 'early', 'runner9']);
  });
});

describe('release.get', () => {
  test('has the one before it, of the same kind and channel', async () => {
    const get = (name: string) => app.staff.support.ok('release.get', { release_id: made[name] ?? '' });
    expect(await get('back')).toMatchObject({ signature: null, previous: { id: made.server2 } });
    expect((await get('server1')).previous).toBeNull();
    expect(await get('withdrawn')).toMatchObject({ signature: 'c2lnbmVk', previous: { id: made.runner9 } });
    expect((await get('early')).previous).toBeNull();
    expect(await app.staff.support.refused('release.get', { release_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('release.record', () => {
  const input = {
    kind: 'server' as const,
    version: '1.2.0',
    commit_sha: '0123456789abcdef0123456789abcdef01234567',
    images: { api: digest, worker: digest },
    migrations: ['0211_ops_fleet'],
    notes: 'Jobs can be queued again',
  };

  test('writes who deployed what, and it is live from then on', async () => {
    const release = await app.staff.admin.ok('release.record', input);
    expect(release).toMatchObject({
      kind: 'server',
      version: '1.2.0',
      images: [
        { name: 'api', digest },
        { name: 'worker', digest },
      ],
      migrations: ['0211_ops_fleet'],
      standing: 'live',
      is_rollback: false,
      released_at: app.clock.now().toISOString(),
      released_by: staff.admin.email,
      runner: null,
    });
    const [audited] = (await app.audit('release.record')).slice(-1);
    expect(audited).toMatchObject({ record_id: release.id, record_name: 'server 1.2.0' });
    expect((await app.staff.support.ok('release.get', { release_id: made.back ?? '' })).standing).toBe(
      'earlier',
    );
  });

  test('keeps when the parity test passed on the commit, or nothing', async () => {
    const parity_passed_at = at(-1);
    const told = await app.staff.admin.ok('release.record', {
      ...input,
      parity_passed_at: parity_passed_at.toISOString(),
    });
    expect(await app.find('releases', told.id)).toMatchObject({ parity_passed_at });
    const silent = await app.staff.admin.ok('release.record', input);
    expect(await app.find('releases', silent.id)).toMatchObject({ parity_passed_at: null });
  });

  test('wants the digest of each image, and no release of the runner', async () => {
    const refused = (more: object) =>
      app.staff.admin.refused('release.record', { ...input, ...more } as typeof input);
    expect(await refused({ images: {} })).toMatchObject({ reason: 'invalid', field: 'images' });
    expect(await refused({ images: { api: 'latest' } })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ kind: 'runner' })).toMatchObject({ reason: 'invalid', field: 'kind' });
    expect(await refused({ commit_sha: 'main' })).toMatchObject({ field: 'commit_sha' });
    const parity_passed_at = at(-1).toISOString();
    expect(await refused({ kind: 'web', parity_passed_at })).toMatchObject({ field: 'parity_passed_at' });
    await app.staff.admin.ok('release.record', {
      kind: 'phone',
      version: '1.0',
      commit_sha: input.commit_sha,
    });
  });
});

type Publishing = AdminInput<'release.runner_publish'>;
const [first, second, third] = [newIdentityKey(), newIdentityKey(), newIdentityKey()];
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const images = { container: digest, vm: `sha256:${'3c'.repeat(32)}` };
const commit_sha = '0123456789abcdef0123456789abcdef01234567';
/** As `infra/runner/sign.sh` hands it over. */
const signed = (version: string, more: Partial<Publishing> = {}, key = first): Publishing => ({
  version,
  channel: 'early',
  commit_sha,
  images,
  signing_key_id: 'rk-1',
  signature: signText(key.private_key, signedReleaseText({ version, images: more.images ?? images })),
  ...more,
});
const publish = (input: Publishing) => app.staff.owner.ok('release.runner_publish', input);
const refusedToPublish = (input: Publishing) => app.staff.owner.refused('release.runner_publish', input);

describe('release.runner_publish', () => {
  test('takes the first key as it comes, and says its fingerprint', async () => {
    expect(await refusedToPublish(signed('0.9.20'))).toMatchObject({
      reason: 'guardrail',
      field: 'signature',
      next: { text: expect.stringContaining('No signing key is known yet') },
    });
    const input = signed('0.9.20', {
      new_key: { public_key: base64(first.public_key) },
      notes: 'Quieter',
    });
    const asked = await app.staff.owner.call('release.runner_publish', input);
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toMatch(
      /Offers 0\.9\.20 on early.*it is the first one.*sha256:[0-9a-f]{64}/,
    );
    const release = await publish(input);
    expect(release).toMatchObject({
      kind: 'runner',
      version: '0.9.20',
      standing: 'offered',
      notes: 'Quieter',
      released_by: staff.owner.email,
      released_at: at(0).toISOString(),
      runner: { channel: 'early', signing_key_id: 'rk-1', withdrawn_at: null },
    });
    const [audited] = (await app.audit('release.runner_publish')).slice(-1);
    expect(audited).toMatchObject({
      record_id: release.id,
      details: { version: '0.9.20', channel: 'early', signing_key_id: 'rk-1' },
    });
    expect((await app.staff.support.ok('release.get', { release_id: release.id })).signature).toBe(
      input.signature,
    );
  });

  test('offers nothing whose signature does not check', async () => {
    const good = signed('0.9.21');
    const refusals = [
      { ...good, signature: signed('0.9.22').signature },
      { ...good, images: { container: digest } },
      signed('0.9.21', {}, second),
      { ...good, signing_key_id: 'rk-9' },
      // A second key that nobody vouched for, and one that vouches for itself.
      signed(
        '0.9.21',
        { signing_key_id: 'rk-2', new_key: { public_key: base64(second.public_key) } },
        second,
      ),
      signed(
        '0.9.21',
        {
          signing_key_id: 'rk-2',
          new_key: {
            public_key: base64(second.public_key),
            signed_by: {
              signing_key_id: 'rk-1',
              signature: signText(
                second.private_key,
                signedKeyText({ id: 'rk-2', public_key: base64(second.public_key) }),
              ),
            },
          },
        },
        second,
      ),
    ];
    for (const input of refusals) {
      expect(await refusedToPublish(input)).toMatchObject({ reason: 'guardrail', field: 'signature' });
    }
    expect(
      await refusedToPublish({ ...good, new_key: { public_key: base64(second.public_key) } }),
    ).toMatchObject({ field: 'signing_key_id' });
    expect(await refusedToPublish({ ...good, signature: 'c2lnbmVk' })).toMatchObject({ field: 'signature' });
    expect(await refusedToPublish({ ...good, images: {} })).toMatchObject({ field: 'images' });
    const { items } = await app.staff.support.ok('release.list', { kinds: ['runner'] });
    expect(items.map(({ version }) => version)).not.toContain('0.9.21');
  });

  test('takes a next key that a known one signed, and keeps two', async () => {
    const next = (id: string, key: typeof first, by: string, voucher: typeof first) => ({
      signing_key_id: id,
      new_key: {
        public_key: base64(key.public_key),
        signed_by: {
          signing_key_id: by,
          signature: signText(voucher.private_key, signedKeyText({ id, public_key: base64(key.public_key) })),
        },
      },
    });
    await publish(signed('0.9.23', next('rk-2', second, 'rk-1', first), second));
    // Both check while one takes over from the other.
    await publish(signed('0.9.24'));
    await publish(signed('0.9.25', next('rk-3', third, 'rk-2', second), third));
    expect(await refusedToPublish(signed('0.9.26'))).toMatchObject({
      next: { text: 'The key rk-1 is not known. Known: rk-3, rk-2.' },
    });
  });

  test('goes on stable after its days on early, with no failed check', async () => {
    const later = (version: string, more: Partial<Publishing> = {}) =>
      signed(version, { signing_key_id: 'rk-3', ...more }, third);
    expect(await refusedToPublish(later('0.9.30', { channel: 'stable' }))).toMatchObject({
      reason: 'guardrail',
      field: 'early',
      next: { text: expect.stringContaining('on early first') },
    });
    await publish(later('0.9.30'));
    const pool = app.database.pool('superseo_owner');
    const outFor = (days: number) =>
      pool.query("update releases set released_at = $1 where version = '0.9.30'", [at(-24 * days)]);
    await outFor(6);
    expect(await refusedToPublish(later('0.9.30', { channel: 'stable' }))).toMatchObject({
      field: 'early',
      next: { text: expect.stringContaining('is on early until 2027-01-13 09:00 UTC') },
    });
    await outFor(7);
    const failed = await buildRunner(app.build, {
      org_id: codonic.id,
      state: 'enrolled',
      last_update: JSON.stringify({ version: '0.9.30', at: at(-1).toISOString(), stayed: false }),
    });
    expect(await refusedToPublish(later('0.9.30', { channel: 'stable' }))).toMatchObject({
      field: 'early',
      next: { text: expect.stringContaining('failed its check on one runner') },
    });
    await pool.query('update runners set last_update = null, version = $1 where id = $2', [
      '0.9.10',
      failed.id,
    ]);
    const asked = await app.staff.owner.call(
      'release.runner_publish',
      later('0.9.30', { channel: 'stable' }),
    );
    expect(asked).toMatchObject({
      would: {
        what: 'Offers 0.9.30 on stable, signed with rk-3. 2 runners would update to it when nothing runs on it.',
      },
    });
    await publish(later('0.9.30', { channel: 'stable' }));
    const { live } = await app.staff.support.ok('release.list', {});
    expect(live.find(({ kind }) => kind === 'runner')?.version).toBe('0.9.30');
  });

  test('is one release for one version, and never goes back', async () => {
    const later = (version: string, more: Partial<Publishing> = {}) =>
      signed(version, { signing_key_id: 'rk-3', ...more }, third);
    expect(await refusedToPublish(later('0.9.30'))).toMatchObject({ reason: 'state' });
    expect(await refusedToPublish(later('0.9.12'))).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('withdrawn') },
    });
    expect(await refusedToPublish(later('0.9.29'))).toMatchObject({ field: 'version' });
    await publish(later('0.9.31'));
    expect(
      await refusedToPublish(later('0.9.31', { channel: 'stable', images: { container: digest } })),
    ).toMatchObject({ field: 'images' });
    expect(
      await refusedToPublish(later('0.9.31', { channel: 'stable', commit_sha: 'f'.repeat(40) })),
    ).toMatchObject({ field: 'images' });
    await buildPlatformSetting(app.build, {
      key: 'runner.policy',
      value: JSON.stringify({ oldest_release: '1.0.0' }),
    });
    expect(await refusedToPublish(later('0.9.32'))).toMatchObject({
      field: 'version',
      next: { text: 'Work goes to 1.0.0 and newer.' },
    });
    await app.database
      .pool('superseo_owner')
      .query("delete from platform_settings where key = 'runner.policy'");
  });
});

describe('release.runner_withdraw', () => {
  test('stops offering it, and says what the channel offers then', async () => {
    const release = await publish(signed('0.9.40', { signing_key_id: 'rk-3' }, third));
    const input = { release_id: release.id, reason: 'It leaks memory' };
    expect(await app.staff.owner.call('release.runner_withdraw', input)).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Offers 0.9.40 on early no more. 0.9.31 is the newest there then. 0 runners on it now keep it until a newer release is offered.',
      },
    });
    expect(await app.staff.owner.ok('release.runner_withdraw', input)).toMatchObject({
      standing: 'withdrawn',
      runner: { withdrawn_at: at(0).toISOString(), withdrawn_by: staff.owner.email },
    });
    const [audited] = (await app.audit('release.runner_withdraw')).slice(-1);
    expect(audited).toMatchObject({ record_id: release.id, reason: 'It leaks memory' });
    expect(await app.staff.owner.refused('release.runner_withdraw', input)).toMatchObject({
      reason: 'state',
    });
  });

  test('is for a release of the runner alone', async () => {
    const refused = (release_id: string) =>
      app.staff.owner.refused('release.runner_withdraw', { release_id });
    expect(await refused(made.web ?? '')).toMatchObject({ field: 'release_id' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
  });
});

let patch = 100;
conforms('admin', 'release', () => app, {
  'release.list': () => ({}),
  'release.get': () => ({ release_id: made.web ?? '' }),
  'release.record': () => ({
    kind: 'web',
    version: '4',
    commit_sha: '0123456789abcdef0123456789abcdef01234567',
    images: { web: digest },
  }),
  'release.runner_publish': () => {
    patch += 1;
    return signed(`0.9.${patch}`, { signing_key_id: 'rk-3' }, third);
  },
  'release.runner_withdraw': async () => {
    patch += 1;
    const values = { kind: 'runner', channel: 'early', signature: 'c2lnbmVk', state: 'offered' } as const;
    return { release_id: (await buildRelease(app.build, { ...values, version: `0.8.${patch}` })).id };
  },
});
