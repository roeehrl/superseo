import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildConnection,
  buildConnectionSecret,
  buildHandoff,
  buildOrgKey,
  buildProviderApp,
  buildProviderKey,
  buildRecording,
  buildRunner,
  buildVaultEntry,
} from '../../src/builders/connections_browser.ts';
import { buildAccount, buildVenue } from '../../src/builders/venue.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let db: TestDatabase;
let build: Build;

beforeAll(async () => {
  const clock = createTestClock();
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
});

afterAll(() => db?.drop());

async function account(org_id: string) {
  const venue = await buildVenue(build);
  return (await buildAccount(build, { org_id, venue_id: venue.id })).id;
}

describe('the builders of connections and the browser', () => {
  it.each([codonic.id, tidewater.id])('makes one row of each kind for %s', async (org_id) => {
    const account_id = await account(org_id);

    const connection = await buildConnection(build, { org_id });
    expect(connection).toMatchObject({ org_id, state: 'connecting', connected_at: null });
    expect(await buildConnectionSecret(build, { org_id, connection_id: connection.id })).toMatchObject({
      org_id,
      connection_id: connection.id,
      used_for: 'connection',
      slot: 'read',
    });
    expect(await buildOrgKey(build, { org_id })).toMatchObject({ org_id });
    expect(await buildRunner(build, { org_id })).toMatchObject({ org_id, state: 'enrolling' });
    expect(await buildBrowserProfile(build, { org_id, account_id })).toMatchObject({
      org_id,
      account_id,
      place: 'cloud',
      state: 'signing_in',
    });

    const session = await buildBrowserSession(build, { org_id });
    expect(session).toMatchObject({ org_id, kind: 'open_web', state: 'queued', place: null });
    expect(await buildVaultEntry(build, { org_id, account_id })).toMatchObject({
      org_id,
      account_id,
      place: 'cloud',
    });
    expect(await buildRecording(build, { org_id, session_id: session.id })).toMatchObject({
      org_id,
      session_id: session.id,
      state: 'recording',
    });
    expect(await buildHandoff(build, { org_id, session_id: session.id })).toMatchObject({
      org_id,
      session_id: session.id,
      state: 'open',
    });
  });

  it('makes the rows of the platform', async () => {
    expect(await buildProviderApp(build)).toMatchObject({ is_enabled: true, ciphertext: null });
    await buildProviderApp(build);
    await build.row('ai_providers', { key: 'anthropic', name: 'Anthropic' });
    expect(await buildProviderKey(build, { provider: 'anthropic' })).toMatchObject({
      provider: 'anthropic',
    });
  });

  it('makes each later state of a connection, a runner and a hand-off', async () => {
    const org_id = codonic.id;
    for (const state of ['healthy', 'degraded', 'lost', 'paused', 'removed'] as const) {
      expect(await buildConnection(build, { org_id, state })).toMatchObject({ state });
    }
    for (const credential_kind of ['none', 'app_installation'] as const) {
      expect(await buildConnection(build, { org_id, credential_kind })).toMatchObject({ credential_kind });
    }
    expect(
      await buildConnectionSecret(build, { org_id, connection_id: null, used_for: 'webhook_signing' }),
    ).toMatchObject({ slot: null });
    for (const state of ['enrolled', 'revoked'] as const) {
      expect(await buildRunner(build, { org_id, state })).toMatchObject({ state, enroll_code_hash: null });
    }
    expect(await buildRunner(build, { org_id, refused_at: build.at() })).toMatchObject({
      state: 'enrolling',
    });
    for (const state of ['taken', 'returned', 'lapsed', 'cancelled'] as const) {
      const session = await buildBrowserSession(build, { org_id });
      expect(await buildHandoff(build, { org_id, session_id: session.id, state })).toMatchObject({ state });
    }
  });

  it('makes a session, its profile, vault entry and recording in each state and place', async () => {
    const org_id = codonic.id;
    const account_id = await account(org_id);
    const runner_id = (await buildRunner(build, { org_id, state: 'enrolled' })).id;
    const profile = await buildBrowserProfile(build, { org_id, account_id, state: 'ready' });
    await buildBrowserProfile(build, { org_id, account_id, runner_id, state: 'ready' });
    await buildVaultEntry(build, { org_id, account_id });
    expect(await buildVaultEntry(build, { org_id, account_id, runner_id })).toMatchObject({
      place: 'runner',
      sealed_value: null,
    });
    expect(await buildBrowserSession(build, { org_id, account_id, kind: 'sign_in' })).toMatchObject({
      place: 'cloud',
    });

    const states = ['starting', 'running', 'handoff', 'closing', 'finished', 'stopped', 'failed'] as const;
    for (const state of states) {
      // One live session for each account, so each has its own.
      const own = await account(org_id);
      expect(await buildBrowserSession(build, { org_id, account_id: own, state })).toMatchObject({
        kind: 'signed_in',
        state,
      });
    }
    expect(await buildBrowserSession(build, { org_id, account_id, profile_id: profile.id })).toMatchObject({
      profile_id: profile.id,
    });

    for (const state of ['stored', 'lost', 'deleted'] as const) {
      const session = await buildBrowserSession(build, { org_id, runner_id, state: 'finished' });
      expect(await buildRecording(build, { org_id, session_id: session.id, runner_id, state })).toMatchObject(
        { state, place: 'runner' },
      );
    }
  });
});
