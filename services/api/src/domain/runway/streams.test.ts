import { describe, expect, it } from 'vitest';
import { daysUntil, endOf, horizonOf } from './dates.ts';
import {
  account,
  campaignId,
  connection,
  enrollment,
  later,
  mailbox,
  now,
  place,
  type RowsValues,
  rowsOf,
  sequence,
  standing,
  task,
} from './pure.fixture.ts';
import { streamsOf } from './streams.ts';

const of = (values: RowsValues) => streamsOf(rowsOf(values));
function only(values: RowsValues) {
  const streams = of(values);
  expect(streams).toHaveLength(1);
  const [stream] = streams;
  if (stream === undefined) throw new Error('No stream');
  return stream;
}
const ends = (values: RowsValues) => {
  const end = endOf(only(values));
  return end === null ? null : [end.why, end.at.toISOString()];
};
const heldFor = (values: RowsValues) => {
  const stream = only(values);
  return [stream.runs, ...stream.held.map(({ why }) => why)];
};

const firstEmails = standing({
  kind: 'email_first',
  account_id: null,
  mailbox_id: 'mailbox',
  scope: {
    campaign: campaignId,
    lead_kind: 'buyer',
    audience_rule: { audience_id: campaignId, traits: [], roles: [], disqualifiers: [] },
  },
});
const byBrowser = {
  standing: [standing({ kind: 'browser_post', route: 'browser' })],
  places: [place({ posts_as: new Set(['account']) })],
};
const month = { id: 'budget', subject: 'product', product_id: 'product', campaign_id: null };

describe('what can stop a stream', () => {
  it('stops when its standing approval ends', () => {
    expect(ends({ standing: [standing()] })).toEqual(['standing_approval_ends', later(20).toISOString()]);
  });

  it('goes on where a newer standing approval has the same scope', () => {
    const values = { standing: [standing(), standing({ id: 'renewed', ends_at: later(40) })] };
    expect(ends(values)).toEqual(['standing_approval_ends', later(40).toISOString()]);
  });

  it('stops on the day of the first planned item outside every standing approval', () => {
    const inside = task({ id: 'a', due_date: '2027-01-13', text_kind: 'weekly_note' });
    const outside = task({ id: 'b', text_kind: 'launch_note' });
    expect(ends({ standing: [standing()], tasks: [inside] })?.[0]).toBe('standing_approval_ends');
    expect(ends({ standing: [standing()], tasks: [outside, inside] })).toEqual([
      'approvals_run_out',
      '2027-01-15T09:00:00.000Z',
    ]);
  });

  it('asks a yes for what a coding agent wrote, and for the first use of an account', () => {
    const byAgent = [task({ written_by_agent: true })];
    expect(ends({ standing: [standing()], tasks: byAgent })?.[0]).toBe('approvals_run_out');
    const fresh = [account({ never_used: true })];
    const two = [task({ id: 'a' }), task({ id: 'b', due_date: '2027-01-20' })];
    const { ends: all } = only({ standing: [standing()], tasks: two, accounts: fresh });
    expect(all.map(({ why }) => why)).toEqual(['approvals_run_out', 'standing_approval_ends']);
  });

  it('stops with the last email of a sequence, and not where a standing approval releases the next', () => {
    const planned = new Map([
      [1, later(1)],
      [2, later(3)],
    ]);
    const wave = sequence({ waits: [0, 2], enrollments: [enrollment(), enrollment({ planned })] });
    expect(ends({ sequences: [wave] })).toEqual(['approvals_run_out', later(3).toISOString()]);
    expect(ends({ sequences: [wave], standing: [firstEmails] })).toEqual([
      'standing_approval_ends',
      later(20).toISOString(),
    ]);
    const paused = { ...firstEmails, state: 'paused' };
    expect(ends({ sequences: [wave], standing: [paused] })?.[0]).toBe('approvals_run_out');
  });

  it('plans who has no time yet by the caps, on the days the mailbox sends, up to the last day', () => {
    // Tuesday, Wednesday, Thursday, Friday, and then Monday.
    const people = Array.from({ length: 5 }, () => enrollment({ next_send_at: null }));
    const wave = sequence({ cap_per_day: 1, enrollments: people });
    expect(ends({ sequences: [wave] })).toEqual(['approvals_run_out', '2027-01-18T09:00:00.000Z']);
    expect(ends({ sequences: [{ ...wave, not_after: later(2) }] })?.[1]).toBe(later(2).toISOString());
    expect(of({ sequences: [sequence({ enrollments: [] })] })).toEqual([]);
  });

  it('stops when the budget of the month runs out, and not where the month ends first', () => {
    const spends = { ...month, amount_micros: 10_000_000, spent_micros: 4_000_000 };
    const values = { standing: [standing()], budgets: [{ ...spends, per_day_micros: 2_000_000 }] };
    expect(ends(values)).toEqual(['budget_runs_out', later(3).toISOString()]);
    expect(ends({ ...values, budgets: [{ ...spends, per_day_micros: 100_000 }] })?.[0]).toBe(
      'standing_approval_ends',
    );
    expect(ends({ sequences: [sequence()], budgets: values.budgets })?.[0]).toBe('approvals_run_out');
  });

  it('stops when the budget of its standing approval runs out at the pace so far', () => {
    const spent = standing({ spent_micros: 8_000_000 });
    expect(ends({ standing: [spent] })).toEqual(['budget_runs_out', later(2.5).toISOString()]);
  });

  it('stops when its connection lapses', () => {
    const connections = [connection({ ends_at: later(5) })];
    const stream = only({ standing: [standing()], connections });
    expect(endOf(stream)).toMatchObject({
      why: 'sign_in_lapses',
      at: later(5),
      move: { operation: 'connection.reconnect', record: { kind: 'connection', id: 'connection' } },
    });
    const values = { standing: [firstEmails], mailboxes: [mailbox({ consent_ends_at: later(4) })] };
    expect(ends(values)).toEqual(['sign_in_lapses', later(4).toISOString()]);
  });

  it('stops when its sign-in lapses, and not where the platform may enter the code', () => {
    const profiles = [
      { place: 'cloud', state: 'ready', ends_at: later(3) },
      { place: 'runner', state: 'ready', ends_at: later(6) },
    ];
    const at = (values: object) => ends({ ...byBrowser, accounts: [account({ profiles, ...values })] });
    expect(at({})).toEqual(['sign_in_lapses', later(6).toISOString()]);
    expect(at({ runs_on: 'cloud_only' })).toEqual(['sign_in_lapses', later(3).toISOString()]);
    expect(at({ signs_in_itself: true })?.[0]).toBe('standing_approval_ends');
  });

  it('stops where a task depends on a decision that keeps waiting', () => {
    const decisions = [{ kind: 'campaign' as const, id: campaignId, campaign_ids: [campaignId] }];
    const tasks = [task({ campaign_id: campaignId })];
    const scoped = [standing({ scope: { text_kinds: ['weekly_note'], campaign: campaignId } })];
    const values = { standing: scoped, tasks };
    expect(ends({ ...values, decisions })).toEqual(['decision_waits', '2027-01-15T09:00:00.000Z']);
    // The same decision with a default is not among the rows, and moves nothing.
    expect(ends(values)?.[0]).toBe('standing_approval_ends');
  });

  it('stops where a task comes after a step that only a person takes', () => {
    const tasks = [task({ after: { id: 'read', owner_id: 'dana' } })];
    expect(endOf(only({ standing: [standing()], tasks }))).toMatchObject({
      why: 'decision_waits',
      move: { operation: 'task.complete', record: { kind: 'task', id: 'read' } },
    });
  });

  it('stops the readings of the AI engines where the next release waits for a person', () => {
    const set = {
      id: 'set',
      product_id: 'product',
      version: 1,
      state: 'released',
      ends_on: '2027-01-25',
      waits: true,
      by_agent: false,
      engines: ['chatgpt'],
    };
    const next = { ...set, id: 'next', version: 2, state: 'waiting_release' };
    expect(ends({ prompt_sets: [set] })).toBeNull();
    expect(ends({ prompt_sets: [next, set] })).toEqual(['decision_waits', '2027-01-24T23:00:00.000Z']);
    expect(ends({ prompt_sets: [{ ...next, waits: false }, set] })).toBeNull();
    expect(heldFor({ prompt_sets: [next] })).toEqual([false, 'waits_for_yes']);
    const profiles = [{ place: 'cloud', state: 'ready', ends_at: later(2) }];
    const accounts = [account({ network: 'chatgpt', profiles })];
    expect(ends({ prompt_sets: [set], accounts })).toEqual(['sign_in_lapses', later(2).toISOString()]);
  });

  it('counts a connection for numbers whose end is known, and no other', () => {
    const sources = [{ product_id: 'product', connection_id: 'connection' }];
    expect(of({ sources })).toEqual([]);
    expect(ends({ sources, connections: [connection({ ends_at: later(9) })] })?.[0]).toBe('sign_in_lapses');
    expect(heldFor({ sources, connections: [connection({ state: 'lost' })] })).toEqual([
      false,
      'connection_lost',
    ]);
  });
});

describe('what has stopped', () => {
  const one = { standing: [standing()] };
  it.each([
    [
      'its standing approval is paused',
      { standing: [standing({ state: 'paused' })] },
      'standing_approval_paused',
    ],
    [
      'all outbound work is paused',
      { ...one, outbound_paused_by: 'organization' as const },
      'outbound_paused',
    ],
    [
      'the product is paused',
      { ...one, products: [{ id: 'product', name: 'Pad', paused: true }] },
      'product_paused',
    ],
    ['the place is paused', { ...one, places: [place({ paused: true })] }, 'place_paused'],
    ['the place is unverified', { ...one, places: [place({ verified: false })] }, 'place_unverified'],
    ['the place got stricter', { ...one, places: [place({ text_tier: 'assisted_draft' })] }, 'waits_for_yes'],
    ['the account is paused', { ...one, accounts: [account({ paused: true })] }, 'account_paused'],
    ['the connection is lost', { ...one, connections: [connection({ state: 'lost' })] }, 'connection_lost'],
    [
      'the connection is paused',
      { ...one, connections: [connection({ state: 'paused' })] },
      'connection_paused',
    ],
    ['the sign-in is lost', byBrowser, 'sign_in_lost'],
    [
      'the mailbox paused itself',
      { sequences: [sequence()], mailboxes: [mailbox({ state: 'paused_itself' })] },
      'mailbox_paused',
    ],
    ['the sequence is paused', { sequences: [sequence({ state: 'paused' })] }, 'sequence_paused'],
    [
      'the budget is spent',
      { ...one, budgets: [{ ...month, amount_micros: 5, spent_micros: 5, per_day_micros: 1 }] },
      'budget_spent',
    ],
    [
      'its request waits',
      { tasks: [task({ state: 'needs_person', queue_group: 'approve' })] },
      'waits_for_yes',
    ],
    [
      'a step in the browser waits',
      { tasks: [task({ state: 'needs_person', queue_group: 'unblock' })] },
      'handoff_waits',
    ],
  ] satisfies [string, RowsValues, string][])('has no date when %s', (_, values, why) => {
    expect(heldFor(values)).toEqual([false, why]);
    expect(endOf(only(values))).toBeNull();
  });

  it('goes on beside a request that waits, and lists the request', () => {
    const waits = task({ approval: { id: 'approval', state: 'pending' } });
    const values = { standing: [standing()], tasks: [waits] };
    expect(ends(values)?.[0]).toBe('standing_approval_ends');
    expect(heldFor(values)).toEqual([true, 'waits_for_yes']);
  });

  it('does not count what is done by hand, or approved already', () => {
    expect(of({ tasks: [task({ route: 'by_hand' }), task({ route: null })] })).toEqual([]);
    expect(ends({ tasks: [task({ approval: { id: 'approval', state: 'approved' } })] })).toBeNull();
  });
});

describe('the dates', () => {
  it('takes the earliest for a product and a first stop, and the latest of the products', () => {
    const streams = of({
      products: [
        { id: 'product', name: 'Pad', paused: false },
        { id: 'other', name: 'hopsesh', paused: false },
        { id: 'idle', name: 'MrFix', paused: false },
      ],
      standing: [
        standing(),
        standing({ id: 'b', kind: 'review_reply', venue_id: 'play', ends_at: later(8), fingerprint: 'b' }),
        standing({ id: 'c', product_id: 'other', ends_at: later(12), fingerprint: 'c' }),
      ],
      places: [place(), place({ id: 'play', name: 'Google Play' })],
    });
    const { products, first_stop, runs_alone_until } = horizonOf(['product', 'other', 'idle'], streams);
    expect(products.map((product) => product.first_stop?.end.at ?? null)).toEqual([
      later(8),
      later(12),
      null,
    ]);
    expect(first_stop?.stream.name).toBe('replies to store reviews on Google Play');
    expect(runs_alone_until).toEqual(later(12));
  });

  it('counts the days of the organization', () => {
    expect(daysUntil(new Date('2027-01-31T23:00:00Z'), now, 'Europe/Berlin')).toBe(20);
    expect(daysUntil(later(-3), now, 'Europe/Berlin')).toBe(0);
  });

  it('says to give the standing approval that is proposed', () => {
    const values = { sequences: [sequence()], standing: [{ ...firstEmails, state: 'proposed' }] };
    expect(endOf(only(values))?.move).toMatchObject({
      operation: 'standing.give',
      record: { kind: 'standing_approval', id: 'standing' },
    });
  });
});
