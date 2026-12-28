/** The parts of the release rule that need no database. */
import { standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import { describe, expect, it } from 'vitest';
import type { Entry } from '../../venues/entry.ts';
import { heldOf, type OverrideRow } from '../../venues/override.ts';
import { inputHash, loadOf, payloadHash, shownHash, storedAs, useBy } from '../payload.ts';
import { placeFrom } from '../place.ts';
import { readScope, scopeFingerprint, scopeSentence, standingScopes } from '../scope.ts';
import { type Caps, capSlot, firstFree } from '../slots.ts';
import { capCeiling, type TermsHeld, type Tighter, tightened } from '../standing.ts';
import { localTime, momentOf, weekOf } from '../zone.ts';

const hour = 3_600_000;
const day = 24 * hour;
const now = new Date('2027-01-12T09:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);
const id = '11111111-1111-4111-8111-111111111111';

/** Numbers from 0 to 1 that are the same in every run. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

describe('the payload and its hash', () => {
  it('is the same for any order of keys and any form of one text, and another for one character', () => {
    const hash = payloadHash({ to: 'a@b.example', text: 'Caf\u00e9' });
    expect(payloadHash({ text: 'Cafe\u0301', to: 'a@b.example' })).toBe(hash);
    expect(payloadHash({ to: 'a@b.example', text: 'Cafe' })).not.toBe(hash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(shownHash(hash)).toBe(`${hash.slice(0, 4)} ${hash.slice(4, 8)} ${hash.slice(8, 12)}`);
  });

  it('tells an item from the input of a caught call, and both from what was changed', () => {
    const payload = { url: 'https://codonic.dev' };
    const row = { operation: 'source.audit_start', payload };
    expect(storedAs({ ...row, payload_hash: payloadHash(payload) })).toBe('item');
    expect(storedAs({ ...row, payload_hash: inputHash('source.audit_start', payload) })).toBe('input');
    expect(storedAs({ ...row, payload_hash: inputHash('product.learn', payload) })).toBeNull();
    expect(storedAs({ ...row, payload: { url: 'x' }, payload_hash: payloadHash(payload) })).toBeNull();
  });

  it('may be sent for 72 hours, for a day after its own time, or until its own end', () => {
    expect(useBy({}, now)).toEqual(later(72 * hour));
    expect(useBy({ send_at: later(5 * day).toISOString() }, now)).toEqual(later(6 * day));
    expect(useBy({ not_after: later(9 * day).toISOString() }, now)).toEqual(later(9 * day));
    expect(useBy({ ends_on: '2027-01-20' }, now)).toEqual(new Date('2027-01-21T00:00:00Z'));
  });

  it('counts the people of a sequence, and one for everything else', () => {
    expect(loadOf({})).toEqual({ units: 1, per_day: 1 });
    expect(loadOf({ people: [1, 2, 3, 4, 5], cap_per_day: 2 })).toEqual({ units: 5, per_day: 2 });
  });
});

describe('the days of an organization', () => {
  it('are those of its time zone, also where the clocks change', () => {
    expect(localTime(new Date('2027-01-12T23:30:00Z'), 'Europe/Berlin')).toEqual({
      date: '2027-01-13',
      minutes: 30,
    });
    for (const date of ['2027-03-27', '2027-03-28', '2027-10-31', '2027-07-01']) {
      const local = { date, minutes: 11 * 60 };
      expect(localTime(momentOf(local, 'Europe/Berlin'), 'Europe/Berlin')).toEqual(local);
    }
    expect(weekOf('2027-01-17')).toBe('2027-01-11');
  });
});

describe('the caps', () => {
  const zone = 'Europe/Berlin';
  const slot = (caps: Caps, leaves: Date[], load = { units: 1, per_day: 1 }, until = later(28 * day)) =>
    capSlot({
      caps,
      released: leaves.map((leaves_at) => ({ leaves_at, load: { units: 1, per_day: 1 } })),
      load,
      from: now,
      until,
      zone,
    });

  it('let an item leave now while there is room, and on the next free day after', () => {
    expect(slot({ per_day: 2 }, [now])).toEqual(now);
    expect(slot({ per_day: 1 }, [now])).toEqual(later(day));
    expect(slot({ per_week: 2 }, [now, later(day)])).toEqual(later(6 * day));
  });

  it('answer nothing for an item that never fits, or that ends before a free day', () => {
    expect(slot({ per_day: 1 }, [now], undefined, later(12 * hour))).toBeNull();
    expect(slot({ per_week: 3 }, [], { units: 4, per_day: 4 })).toBeNull();
  });

  it('start the people of a sequence over sending days, and not at a weekend', () => {
    // Tuesday to Friday are 8, and Monday the rest: the week holds 8.
    expect(slot({ per_day: 2, per_week: 8 }, [], { units: 10, per_day: 2 })).toEqual(now);
    expect(slot({ per_day: 2, per_week: 7 }, [], { units: 10, per_day: 2 })).toEqual(later(day));
  });

  it('are never passed, whatever was released', () => {
    const next = numbers(7);
    for (let round = 0; round < 200; round += 1) {
      const caps = { per_day: 1 + Math.floor(next() * 3), per_week: 1 + Math.floor(next() * 9) };
      const released: Date[] = [];
      for (let item = 0; item < 12; item += 1) {
        const at = slot(caps, released, undefined, later(400 * day));
        if (at === null) throw new Error('One item always fits');
        released.push(at);
      }
      const days = new Map<string, number>();
      const weeks = new Map<string, number>();
      for (const at of released) {
        const { date } = localTime(at, zone);
        days.set(date, (days.get(date) ?? 0) + 1);
        weeks.set(weekOf(date), (weeks.get(weekOf(date)) ?? 0) + 1);
      }
      expect(Math.max(...days.values())).toBeLessThanOrEqual(caps.per_day);
      expect(Math.max(...weeks.values())).toBeLessThanOrEqual(caps.per_week);
    }
  });
});

/** A place of the rulebook, with what the organization set for it and for the site that it is on. */
function placeOf(
  entry: Partial<Entry> = {},
  own: Partial<OverrideRow> | null = null,
  network: Partial<OverrideRow> | null = null,
) {
  const row = (values: Partial<OverrideRow> | null) =>
    values === null
      ? null
      : ({ pacing: {}, autopost: {}, autopost_off: {}, paused_at: null, ...values } as OverrideRow);
  const written = {
    id,
    network: 'reddit',
    community: 'r/selfhosted',
    is_network: false,
    name: 'r/selfhosted',
    verify_state: 'verified',
    text_tier: 'draft_ok',
    listen_route: 'browser',
    post_route: 'browser',
    reply_route: 'browser',
    pacing: {},
    ...entry,
  } as Entry;
  return placeFrom(heldOf(written, row(own), row(network), null));
}

describe('the pace', () => {
  it('finds the first moment that no window forbids, looking back and ahead', () => {
    const at = now.getTime();
    expect(firstFree(now, [{ times: [at - hour], most: 1, within: day }])).toEqual(later(23 * hour));
    expect(firstFree(now, [{ times: [at + hour], most: 1, within: 2 * hour }])).toEqual(later(3 * hour));
    expect(firstFree(now, [{ times: [at - hour], most: 2, within: day }])).toEqual(now);
  });

  it('takes the stricter of the rulebook and the organization', () => {
    expect(placeOf().pacing).toMatchObject({
      account_per_day: 1,
      account_per_week: 3,
      minutes_after_last_post: 30,
      community: { posts: 1, days: 14 },
      is_stated: false,
    });
    const own = { account_per_week: 2, minutes_after_last_post: 60, community: { posts: 1, days: 7 } };
    const { pacing } = placeOf(
      { pacing: { account_per_week: 5, community: { posts: 1, days: 30 } } },
      { pacing: own },
    );
    expect(pacing).toMatchObject({
      account_per_week: 2,
      minutes_after_last_post: 60,
      community: { posts: 1, days: 30 },
      is_stated: true,
    });
    expect(placeOf({}, { text_tier: 'brief_only' }).text_tier).toBe('brief_only');
    expect(placeOf({ text_tier: 'assisted_draft' }, { text_tier: 'draft_ok' }).text_tier).toBe(
      'assisted_draft',
    );
    expect(placeOf({ verify_state: 'unverified' })).toMatchObject({
      text_tier: 'assisted_draft',
      post_route: 'by_hand',
    });
  });

  it('takes what was set for the whole site where the community has nothing of its own', () => {
    const site = { text_tier: 'brief_only', pacing: { account_per_week: 2 }, paused_at: now } as const;
    expect(placeOf({}, null, site)).toMatchObject({
      text_tier: 'brief_only',
      paused: true,
      pacing: { account_per_week: 2, is_stated: true },
    });
  });

  it('gives a whole site no cap for its communities unless its entry writes one', () => {
    const site = { community: null, is_network: true };
    expect(placeOf(site).pacing).toMatchObject({ community: null, is_stated: false });
    expect(placeOf({ ...site, pacing: { community: { posts: 1, days: 7 } } }).pacing.community).toMatchObject(
      { posts: 1, days: 7 },
    );
  });
});

describe('a scope', () => {
  const texts = { text_kinds: ['weekly_note'], campaign: null };

  it('exists for exactly the eight kinds', () => {
    expect(Object.keys(standingScopes).sort()).toEqual(standingKinds.map(({ key }) => key).sort());
    expect(() => readScope('billing_change', texts)).toThrow();
  });

  it('refuses what a standing approval of its kind never covers', () => {
    const listing = { store: 'app_store', product_source_id: null };
    for (const [kind, scope] of [
      ['review_reply', { listing, star_range: { from: 4, to: 5 }, review_kinds: ['fault'] }],
      ['review_reply', { listing, star_range: { from: 4, to: 5 }, review_kinds: ['price_complaint'] }],
      ['email_answer', { campaign: null, reply_details: ['wants_to_go_on'] }],
      ['email_answer', { campaign: null, reply_details: ['complaint'] }],
      [
        'email_first',
        {
          campaign: id,
          lead_kind: 'editor',
          audience_rule: { audience_id: id, traits: [], roles: [], disqualifiers: [] },
        },
      ],
      ['post_api', { text_kinds: [], campaign: null }],
      ['post_api', { ...texts, or_anything: true }],
    ] as const) {
      expect(() => readScope(kind, scope), kind).toThrow();
    }
  });

  it('has one fingerprint for one scope, and another when any field differs', () => {
    const fields = {
      product_id: id,
      kind: 'post_api',
      venue_id: id,
      account_id: id,
      mailbox_id: null,
      route: 'api',
      scope: readScope('post_api', { text_kinds: ['b', 'a'], campaign: null }).scope,
    } as const;
    const print = scopeFingerprint(fields);
    expect(
      scopeFingerprint({
        ...fields,
        scope: readScope('post_api', { text_kinds: ['a', 'b', 'a'], campaign: null }).scope,
      }),
    ).toBe(print);
    const other = '22222222-2222-4222-8222-222222222222';
    const changed = [
      { ...fields, product_id: other },
      { ...fields, kind: 'reply_api' as const },
      { ...fields, venue_id: other },
      { ...fields, account_id: other },
      { ...fields, mailbox_id: other },
      { ...fields, route: 'browser' },
      { ...fields, scope: readScope('post_api', { text_kinds: ['a'], campaign: null }).scope },
    ].map(scopeFingerprint);
    expect(new Set([print, ...changed]).size).toBe(8);
  });

  it('is said in one sentence from its own fields', () => {
    expect(
      scopeSentence(readScope('post_api', texts), { product: 'Codonic', place: 'r/tools', from: 'codonic' }),
    ).toBe('Posts of these kinds: weekly note, for Codonic, in r/tools, from codonic.');
  });
});

describe('tightening', () => {
  const held: TermsHeld = {
    caps: { per_day: 3 },
    budget_cents: 500,
    ends_at: later(20 * day),
    hold_minutes: 10,
  };

  it('takes each stricter value, and a cap that was not there', () => {
    const change = {
      caps: { per_day: 2, per_week: 5 },
      budget_cents: 100,
      ends_at: later(day),
      hold_minutes: 30,
    };
    expect(tightened(held, change)).toEqual({ terms: change, looser: [] });
  });

  it('names each value that asks for more', () => {
    const change = { caps: { per_day: 4 }, budget_cents: 501, ends_at: later(21 * day), hold_minutes: 9 };
    const { terms, looser } = tightened(held, change);
    expect(looser).toEqual(['caps.per_day', 'budget_cents', 'ends_at', 'hold_minutes']);
    expect(terms).toEqual(held);
  });

  it('never lets out more than before, for any change', () => {
    const next = numbers(11);
    const maybe = <Value>(value: Value) => (next() < 0.5 ? undefined : value);
    const whole = (most: number) => 1 + Math.floor(next() * most);
    const terms = (): TermsHeld => {
      const perWeek = maybe(whole(20));
      return {
        caps: { per_day: whole(9), ...(perWeek === undefined ? {} : { per_week: perWeek }) },
        budget_cents: whole(900),
        ends_at: later(whole(90) * day),
        hold_minutes: whole(90),
      };
    };
    for (let round = 0; round < 2000; round += 1) {
      const before = terms();
      const asked = terms();
      const change: Tighter = Object.fromEntries(Object.entries(asked).filter(() => next() < 0.7));
      const { terms: after, looser } = tightened(before, change);
      const cap = (caps: Caps, key: keyof Caps) => caps[key] ?? Number.POSITIVE_INFINITY;
      expect(cap(after.caps, 'per_day')).toBeLessThanOrEqual(cap(before.caps, 'per_day'));
      expect(cap(after.caps, 'per_week')).toBeLessThanOrEqual(cap(before.caps, 'per_week'));
      expect(after.budget_cents).toBeLessThanOrEqual(before.budget_cents);
      expect(after.ends_at.getTime()).toBeLessThanOrEqual(before.ends_at.getTime());
      expect(after.hold_minutes).toBeGreaterThanOrEqual(before.hold_minutes);
      // Nothing is dropped in silence: a value that was not taken is named.
      if (looser.length === 0) {
        expect(after).toMatchObject({ ...change, caps: { ...before.caps, ...change.caps } });
      }
    }
  });
});

describe('the ceiling of a cap', () => {
  const place = placeOf();
  it('is the pace of the place, the cap of the mailbox, or half the pace for a post as a person', () => {
    expect(capCeiling('post_api', place, null)).toEqual({ per_day: 1, per_week: 3 });
    expect(capCeiling('browser_post', place, null)).toEqual({ per_day: 1, per_week: 1 });
    expect(capCeiling('email_first', place, 12)).toEqual({ per_day: 12, per_week: 60 });
    expect(capCeiling('email_answer', place, 12)).toBeNull();
    expect(capCeiling('reply_api', place, null)).toEqual({ per_day: 1, per_week: 3 });
    expect(capCeiling('browser_post', placeOf({ pacing: { account_per_week: 1 } }), null)).toEqual({
      per_day: 1,
      per_week: 0,
    });
    expect(capCeiling('reply_api', placeOf({ pacing: { account_per_day: 4 } }), null)).toEqual({
      per_day: 4,
      per_week: 3,
    });
  });
});
