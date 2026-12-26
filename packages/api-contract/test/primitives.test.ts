import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { answerSchema, answerStatuses, mainRoleReaches, mainRoleSchema, systemClock } from '../src/index.ts';

const id = '018f0000-0000-4000-8000-000000000001';
const at = '2027-01-12T09:00:00.000Z';
const link = 'https://superseo.example/approvals/1';
const releasedUnder = { standing_approval_id: id, approval_id: id, fingerprint: 'f', leaves_at: at, link };

describe('the answer envelope', () => {
  const schema = answerSchema(z.strictObject({ name: z.string() }));

  it.each([
    { status: 'ok', data: { name: 'Pad' }, event: 7 },
    { status: 'released', released_under: releasedUnder },
    {
      status: 'pending_approval',
      approval: { id, state: 'pending', fingerprint: 'f', expires_at: at, link },
    },
    { status: 'needs_confirm', would: { what: 'Deletes Pad', cost_micros: 0 } },
    { status: 'refused', refusal: { reason: 'role', needs: 'admin', next: { text: 'Ask an admin' } } },
  ])('takes $status', (answer) => {
    expect(schema.safeParse(answer).success).toBe(true);
  });

  it('has the five statuses of the catalog', () => {
    expect(answerStatuses).toEqual(['ok', 'released', 'pending_approval', 'needs_confirm', 'refused']);
  });

  it.each([
    [
      'released_under with another status',
      { status: 'ok', data: { name: 'Pad' }, released_under: releasedUnder },
    ],
    ['released without released_under', { status: 'released' }],
    ['an unknown field', { status: 'ok', data: { name: 'Pad' }, note: 'x' }],
    ['a reason that is not on the list', { status: 'refused', refusal: { reason: 'mood' } }],
  ])('refuses %s', (_, answer) => {
    expect(schema.safeParse(answer).success).toBe(false);
  });
});

describe('roles', () => {
  it('are ranked', () => {
    expect(mainRoleSchema.options).toEqual(['viewer', 'member', 'admin', 'owner']);
    expect(mainRoleReaches('admin', 'member')).toBe(true);
    expect(mainRoleReaches('viewer', 'member')).toBe(false);
  });
});

describe('the system clock', () => {
  it('stops a wait when it is told to', async () => {
    const stop = new AbortController();
    const waiting = systemClock.wait(60_000, stop.signal);
    stop.abort(new Error('stopped'));
    await expect(waiting).rejects.toThrow('stopped');
  });
});
