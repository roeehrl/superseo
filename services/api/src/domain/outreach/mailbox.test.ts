/** Regression tests: `outreach/mailbox.ts` passes the latest `provider_limit` timestamp from `pause_history`. */
import { json } from '@superseo/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ReadContext } from '../../context.ts';
import { callers, createWorld, idOf, orgId, type World } from '../machines/world.fixture.ts';
import { findMailbox, resumeProblem, showMailbox, standingCauses } from './mailbox.ts';

const hour = 3_600_000;
let world: World;
let connectionId: string;

beforeAll(async () => {
  world = await createWorld();
  connectionId = await world.insert('connections', {
    id: idOf('conn:gmail'),
    provider: 'gmail',
    kind: 'mail',
    state: 'healthy',
    connected_at: world.clock.now(),
  });
});
afterAll(() => world?.close());
beforeEach(async () => {
  await world.clear('mailboxes');
});

const asRead = <Result>(work: (ctx: ReadContext) => Promise<Result>) =>
  world.as(callers.owner, 'outreach.mailbox_get', (call) =>
    work({
      trx: call.trx,
      caller: call.caller,
      who: {
        membership_id: world.membershipId,
        identity_id: idOf('identity'),
        login_id: null,
        run_id: null,
      },
      server: 'main',
      operation: call.operation,
      orgId,
      clock: world.clock,
      ids: world.ids,
      hard: { mcp: true, outbound: true, agents: true },
      now: world.clock.now(),
      port: call,
    } as unknown as ReadContext),
  );

const pauseEntry = (at: Date) => ({
  at: at.toISOString(),
  signal: 'provider_limit',
  why: 'The mail provider refused a message as over its own limit.',
  by: null,
  via_login_id: null,
  message_ids: [],
  people_held: 0,
  cap_before: 10,
  resumed_at: null,
  resumed_by: null,
  cap_after: null,
});

const insertMailbox = (name: string, values: Record<string, unknown>) =>
  world.insert('mailboxes', {
    id: idOf(name),
    connection_id: connectionId,
    owner_member_id: world.membershipId,
    state: 'paused_itself',
    paused_at: world.clock.now(),
    resume_not_before: null,
    last_synced_at: world.clock.now(),
    checks: json({}),
    sending_hours: json({ days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }),
    ...values,
  });

describe('mailbox provider_limit from pause_history', () => {
  it('blocks resume until 24h after the latest provider_limit entry even when resume_not_before is null', async () => {
    const older = world.at(-30 * hour);
    const latest = world.at(-2 * hour);
    const expectedUntil = new Date(latest.getTime() + 24 * hour);
    const id = await insertMailbox('box:recent-limit', {
      pause_history: json([pauseEntry(older), pauseEntry(latest)]),
    });

    const outcome = await asRead(async (ctx) => {
      const row = await findMailbox(ctx, id);
      return {
        causes: await standingCauses(ctx, row),
        problem: await resumeProblem(ctx, row),
      };
    });

    expect(outcome.causes).toEqual([
      expect.objectContaining({
        signal: 'provider_limit',
        level: 3,
        not_before: expectedUntil,
      }),
    ]);
    expect(outcome.problem).toBe(
      `This mailbox can start again from ${expectedUntil.toISOString().slice(0, 16)}Z.`,
    );
  });

  it('allows resume once the latest provider_limit entry has expired', async () => {
    const expired = world.at(-25 * hour);
    const id = await insertMailbox('box:expired-limit', {
      pause_history: json([pauseEntry(expired)]),
    });

    const outcome = await asRead(async (ctx) => {
      const row = await findMailbox(ctx, id);
      return {
        causes: await standingCauses(ctx, row),
        problem: await resumeProblem(ctx, row),
      };
    });

    expect(outcome.causes).toEqual([]);
    expect(outcome.problem).toBeNull();
  });

  it('surfaces a recent provider_limit entry as a health warning on a sending mailbox', async () => {
    const latest = world.at(-2 * hour);
    const id = await insertMailbox('box:sending-limit', {
      state: 'sending',
      paused_at: null,
      pause_history: json([pauseEntry(latest)]),
    });

    const shown = await asRead((ctx) => showMailbox(ctx, id));
    expect(shown.health).toEqual({
      level: 'warning',
      causes: ['The mail provider refused a message as over its own limit.'],
    });
  });
});
