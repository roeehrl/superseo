import { people } from '@superseo/api/testing';
import { buildVaultEntry } from '@superseo/testing/builders/connections_browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openBox, sealingKeyId } from '../../../../src/domain/secrets/broker/index.ts';
import {
  type BrowserApp,
  buildRunnerNow,
  buildSignedIn,
  change,
  cloudKey,
  createBrowserApp,
  failsAtTheEnd,
  forgetQueued,
  olderCloudKey,
  org_id,
  runnerKey,
  sealedBy,
  site,
} from './world.ts';

const secret = 'correct horse battery staple';
const origin = `https://${site}`;
let app: BrowserApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());

const newAccount = async () => (await buildSignedIn(app)).account.id;
const entries = (account_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('vault_entries').selectAll().where('account_id', '=', account_id).execute(),
  );

async function toSet(account_id: string, more: { key?: typeof cloudKey; runner_id?: string } = {}) {
  const what = { account_id, kind: 'password' as const, origin };
  return {
    ...what,
    label: 'The forum',
    at:
      more.runner_id === undefined
        ? { place: 'cloud' as const }
        : { place: 'runner' as const, runner_id: more.runner_id },
    sealed: await sealedBy(more.key ?? cloudKey, what, secret),
  };
}

describe('browser.vault_set', () => {
  it('provisions a ready cloud browser_profile when saving a cloud password without one', async () => {
    const { buildAccount, buildVenue } = await import('@superseo/testing/builders/venue');
    const venue = await buildVenue(app.build, { url: origin, hosts: [site] });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, runs_on: 'cloud_only' });
    const input = await toSet(account.id);
    await app.as.admin.ok('browser.vault_set', input);
    const profiles = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('browser_profiles')
        .selectAll()
        .where('org_id', '=', org_id)
        .where('account_id', '=', account.id)
        .where('place', '=', 'cloud')
        .execute(),
    );
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ state: 'ready', place: 'cloud' });
  });

  it('keeps a box that only the cloud broker opens, and shows nothing of it', async () => {
    const account_id = await newAccount();
    const input = await toSet(account_id);
    const answer = await app.as.admin.call('browser.vault_set', input);
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        account_id,
        kind: 'password',
        origin,
        place: 'cloud',
        runner: null,
        set_by: { name: 'Omar Haddad' },
      },
    });
    const [row] = await entries(account_id);
    expect(await openBox(cloudKey, row?.sealed_value ?? Buffer.of(), { org_id, ...input })).toBe(secret);
    const seen = JSON.stringify([
      answer,
      await app.audit('browser.vault_set'),
      await app.events(),
      app.fakes.jobs.of('runway.compute'),
      await app.as.viewer.ok('browser.vault_list', { account_id }),
    ]);
    expect(seen).not.toContain(input.sealed);
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
  });

  it('changes the entry of the same site and kind, and takes the key before the newest too', async () => {
    const account_id = await newAccount();
    const first = await app.as.admin.ok('browser.vault_set', await toSet(account_id));
    const second = await app.as.admin.ok('browser.vault_set', {
      ...(await toSet(account_id, { key: olderCloudKey })),
      label: 'Changed',
    });
    expect(second).toMatchObject({ id: first.id, label: 'Changed' });
    expect(await entries(account_id)).toHaveLength(1);
  });

  it('sends the box of a runner to its machine and keeps the label alone', async () => {
    const account_id = await newAccount();
    const runner = await buildRunnerNow(app);
    const input = await toSet(account_id, { key: runnerKey, runner_id: runner.id });
    const entry = await app.as.admin.ok('browser.vault_set', input);
    expect(entry).toMatchObject({ place: 'runner', runner: { id: runner.id } });
    expect(await entries(account_id)).toMatchObject([{ sealed_value: null }]);
    expect(app.machines.told).toEqual([
      {
        runner_id: runner.id,
        message: {
          kind: 'vault_set',
          vault_entry_id: entry.id,
          account_id,
          entry_kind: 'password',
          origin,
          sealed: input.sealed,
        },
      },
    ]);

    app.machines.isOn = false;
    const other = await newAccount();
    const late = await toSet(other, { key: runnerKey, runner_id: runner.id });
    expect(await app.as.admin.refused('browser.vault_set', late)).toMatchObject({ reason: 'state' });
    expect(await entries(other)).toEqual([]);
    app.machines.isOn = true;
  });

  it('refuses a value that was not sealed for this place, and says nothing of it', async () => {
    const account_id = await newAccount();
    const input = await toSet(account_id);
    const clear = Buffer.from(secret).toString('base64');
    for (const sealed of [clear, (await toSet(account_id, { key: runnerKey })).sealed]) {
      const refusal = await app.as.admin.refused('browser.vault_set', { ...input, sealed });
      expect(refusal).toMatchObject({ reason: 'invalid', field: 'sealed' });
      expect(JSON.stringify(refusal)).not.toContain(sealed);
    }
    expect(await entries(account_id)).toEqual([]);
  });

  it('refuses a site that no session opens, a page of a site, and what is no account', async () => {
    const input = await toSet(await newAccount());
    for (const wrong of [
      'https://app.superseo.example',
      'https://mail.google.com',
      `${origin}/login`,
      `http://${site}`,
    ]) {
      expect(
        await app.as.admin.refused('browser.vault_set', { ...input, origin: wrong }),
        wrong,
      ).toMatchObject({ reason: 'invalid', field: 'origin' });
    }
    await change(app, 'accounts', input.account_id, { removed_at: app.clock.now() });
    expect(await app.as.admin.refused('browser.vault_set', input)).toMatchObject({ reason: 'not_found' });
  });

  it('keeps nothing in the cloud for an account that is set to runners only', async () => {
    const input = await toSet(await newAccount());
    await change(app, 'accounts', input.account_id, { runs_on: 'runner_only' });
    expect(await app.as.admin.refused('browser.vault_set', input)).toMatchObject({
      reason: 'state',
      next: { operation: 'account.update' },
    });
  });

  it('refuses a runner that is no place for a secret', async () => {
    const account_id = await newAccount();
    const set = async (runner_id: string) =>
      app.as.admin.refused('browser.vault_set', await toSet(account_id, { key: runnerKey, runner_id }));
    const { id } = await buildRunnerNow(app, { sealing_key: null });
    expect(await set(id)).toMatchObject({ reason: 'state', next: { operation: 'runner.get' } });
    const refused = await buildRunnerNow(app, { refused_at: app.clock.now(), refused_reason: 'Too old' });
    expect(await set(refused.id)).toMatchObject({ reason: 'state' });
    expect(await set(account_id)).toMatchObject({ reason: 'not_found' });
  });
});

describe('browser.vault_list', () => {
  it('has labels, kinds and origins by account and kind, in pages', async () => {
    const account_id = await newAccount();
    const older = await buildVaultEntry(app.build, { org_id, account_id, set_by: people.dana.membershipId });
    const newer = await buildVaultEntry(app.build, {
      org_id,
      account_id,
      kind: 'totp_seed',
      set_at: new Date(app.clock.now().getTime() + 1000),
    });
    const list = (input: object) => app.as.viewer.ok('browser.vault_list', { account_id, ...input });
    const all = await list({});
    expect(all.seal_to).toBeNull();
    expect(all.items).toEqual([
      expect.objectContaining({ id: newer.id, kind: 'totp_seed', set_by: null }),
      {
        id: older.id,
        account_id,
        kind: 'password',
        label: older.label,
        origin: older.origin,
        place: 'cloud',
        runner: null,
        set_by: { id: people.dana.membershipId, name: people.dana.name, via: null },
        set_at: older.set_at.toISOString(),
        last_used_at: null,
      },
    ]);
    expect((await list({ kind: 'password' })).items.map(({ id }) => id)).toEqual([older.id]);
    const one = await list({ limit: 1 });
    expect(await list({ limit: 1, cursor: one.next_cursor })).toMatchObject({
      items: [{ id: older.id }],
      next_cursor: null,
    });
  });

  it('gives the page the key of the place that it seals for', async () => {
    const seal = async (seal_for: { place: 'cloud' } | { place: 'runner'; runner_id: string }) =>
      (await app.as.admin.ok('browser.vault_list', { seal_for })).seal_to;
    const shown = async (key: Uint8Array) => ({
      key_id: await sealingKeyId(key),
      public_key: Buffer.from(key).toString('base64'),
    });
    expect(await seal({ place: 'cloud' })).toEqual(await shown(cloudKey.publicKey));
    const runner = await buildRunnerNow(app);
    expect(await seal({ place: 'runner', runner_id: runner.id })).toEqual(await shown(runnerKey.publicKey));
  });
});

describe('browser.vault_remove', () => {
  it('says what will wait for a person, and deletes the entry at once', async () => {
    const account_id = await newAccount();
    for (const [kind, words] of [
      ['password', 'The next sign-in'],
      ['totp_seed', 'The next code step'],
    ] as const) {
      const { id: vault_entry_id, label } = await buildVaultEntry(app.build, { org_id, account_id, kind });
      expect(await app.as.admin.call('browser.vault_remove', { vault_entry_id })).toMatchObject({
        status: 'needs_confirm',
        would: { what: expect.stringContaining(words) },
      });
      expect(await app.as.admin.ok('browser.vault_remove', { vault_entry_id })).toEqual({
        vault_entry_id,
        account_id,
        label,
        on_runner: null,
      });
      expect(await app.as.admin.refused('browser.vault_remove', { vault_entry_id })).toMatchObject({
        reason: 'not_found',
      });
    }
    expect(await entries(account_id)).toEqual([]);
  });

  it('tells the machine of a runner', async () => {
    const account_id = await newAccount();
    const runner = await buildRunnerNow(app);
    const { id: vault_entry_id } = await buildVaultEntry(app.build, {
      org_id,
      account_id,
      runner_id: runner.id,
    });
    expect(await app.as.admin.ok('browser.vault_remove', { vault_entry_id })).toMatchObject({
      on_runner: 'being_removed',
    });
    const told = app.machines.told.length;
    expect(await forgetQueued(app)).toEqual(['removed']);
    expect(app.machines.told).toHaveLength(told + 1);
    expect(app.machines.told.at(-1)).toEqual({
      runner_id: runner.id,
      message: { kind: 'vault_remove', vault_entry_id },
    });
  });

  it('leaves the secret where it is when the removal fails at its end', async () => {
    const runner = await buildRunnerNow(app);
    const { id: vault_entry_id } = await buildVaultEntry(app.build, {
      org_id,
      account_id: await newAccount(),
      runner_id: runner.id,
    });
    const told = app.machines.told.length;
    await failsAtTheEnd(app, 'browser.vault_remove', () =>
      app.as.admin.call('browser.vault_remove', { vault_entry_id }, { confirm: true }),
    );
    expect(await forgetQueued(app)).toEqual(['stays']);
    expect(app.machines.told).toHaveLength(told);
    expect(await app.find('vault_entries', vault_entry_id)).toBeDefined();
  });

  it('says that a revoked runner is out of reach', async () => {
    const runner = await buildRunnerNow(app, { state: 'revoked' });
    const { id: vault_entry_id } = await buildVaultEntry(app.build, {
      org_id,
      account_id: await newAccount(),
      runner_id: runner.id,
    });
    expect(await app.as.admin.call('browser.vault_remove', { vault_entry_id })).toMatchObject({
      would: { what: expect.stringContaining('by hand') },
    });
    expect(await app.as.admin.ok('browser.vault_remove', { vault_entry_id })).toMatchObject({
      on_runner: 'out_of_reach',
    });
  });
});
