/** Regression tests: `judgeMailbox` forwards the latest `provider_limit` timestamp from `pause_history`. */
import { json } from '@superseo/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteContext } from '../../context.ts';
import { createWorld, idOf, jobCaller, orgId, type World } from '../machines/world.fixture.ts';

const mailboxLevelSpy = vi.hoisted(() => vi.fn());

vi.mock('@superseo/guardrails/sending', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@superseo/guardrails/sending')>();
  mailboxLevelSpy.mockImplementation(actual.mailboxLevel);
  return { ...actual, mailboxLevel: mailboxLevelSpy };
});

import { judgeMailbox } from './health.ts';

const hour = 3_600_000;
const today = '2027-01-12';
let world: World;

beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world?.close());
beforeEach(async () => {
  mailboxLevelSpy.mockClear();
  await world.clear('mail_health');
  await world.clear('mailboxes');
});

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

const asWrite = <Result>(work: (ctx: WriteContext) => Promise<Result>) =>
  world.as(jobCaller('mail.sync'), 'mail.sync', (call) =>
    work({
      trx: call.trx,
      caller: call.caller,
      who: { membership_id: null, identity_id: null, login_id: null, run_id: null },
      server: 'main',
      operation: call.operation,
      orgId,
      clock: world.clock,
      ids: world.ids,
      hard: { mcp: true, outbound: true, agents: true },
      now: world.clock.now(),
      port: call,
      machines: world.machines,
      trip: async () => [],
      emit: async () => {},
      enqueue: async () => {},
    } as unknown as WriteContext),
  );

describe('judgeMailbox provider_limit from pause_history', () => {
  it('passes the latest provider_limit timestamp into mailboxLevel', async () => {
    const older = world.at(-30 * hour);
    const latest = world.at(-2 * hour);
    const mailboxId = await world.insert('mailboxes', {
      id: idOf('box:judge-limit'),
      state: 'sending',
      cap_today: 10,
      pause_history: json([pauseEntry(older), pauseEntry(latest)]),
    });
    await world.insert('mail_health', {
      id: undefined,
      mailbox_id: mailboxId,
      day: today,
      sent: 5,
      hard_bounces: 2,
    });

    const outcome = await asWrite((ctx) => judgeMailbox(ctx, mailboxId, 'hard_bounce', today));

    expect(mailboxLevelSpy).toHaveBeenCalledTimes(1);
    expect(mailboxLevelSpy.mock.calls[0]?.[0]).toMatchObject({ provider_limit_at: latest });
    expect(outcome).toEqual({ paused: true, standing: [] });
  });

  it('passes null when pause_history has no provider_limit entry', async () => {
    const mailboxId = await world.insert('mailboxes', {
      id: idOf('box:judge-none'),
      state: 'sending',
      cap_today: 10,
      pause_history: json([]),
    });
    await world.insert('mail_health', {
      id: undefined,
      mailbox_id: mailboxId,
      day: today,
      sent: 5,
      hard_bounces: 1,
    });

    const outcome = await asWrite((ctx) => judgeMailbox(ctx, mailboxId, 'hard_bounce', today));

    expect(mailboxLevelSpy).toHaveBeenCalledTimes(1);
    expect(mailboxLevelSpy.mock.calls[0]?.[0]).toMatchObject({ provider_limit_at: null });
    expect(outcome).toEqual({ paused: false, standing: [] });
  });
});
