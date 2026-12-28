/** The times as functions, also where the clocks change. */
import { noticeRules } from '@superseo/api-contract/manifest/notices';
import { describe, expect, it } from 'vitest';
import { afterQuiet, emailTime, nextNudge, nextTry, nudgeNow, startOf } from '../timing.ts';
import { lastTime, momentOf, nextTime } from '../zone.ts';

const at = (text: string) => new Date(`${text}Z`);
const hour = 3_600_000;
const rule = (event: string) => {
  const found = noticeRules.find((one) => one.event === event);
  if (found === undefined) throw new Error(event);
  return found;
};
const start = at('2027-01-12T09:00');
/** The hours after the start at which a notice is nudged, one after the other. */
function ladder(event: string, endsAt: Date | null, steps: number): (number | null)[] {
  const found: (number | null)[] = [];
  let after = start;
  for (let n = 0; n < steps; n += 1) {
    const next = nextNudge(rule(event), start, endsAt, after);
    found.push(next === null ? null : (next.getTime() - start.getTime()) / hour);
    if (next === null) break;
    after = next;
  }
  return found;
}

describe('the nudges', () => {
  it('of a stop are after 1 and 4 hours, then once a day', () => {
    expect(ladder('standing.paused', null, 5)).toEqual([1, 4, 24, 48, 72]);
  });
  it('of a hand-off are after 5 and 20 minutes', () => {
    expect(ladder('handoff.opened', null, 3)).toEqual([5 / 60, 20 / 60, 24]);
  });
  it('of a needs_you is one, 24 hours before its end, and none inside them', () => {
    expect(ladder('approval.requested', new Date(start.getTime() + 72 * hour), 3)).toEqual([48, null]);
    expect(ladder('approval.requested', new Date(start.getTime() + 20 * hour), 3)).toEqual([null]);
    expect(ladder('approval.requested', null, 3)).toEqual([null]);
  });
  it('of a needs_you move with its end, and are dropped with it', () => {
    const after = (hours: number) => new Date(start.getTime() + hours * hour);
    const moved = (endsAt: Date | null, planned: Date | null, event = 'campaign.proposed') =>
      nudgeNow(rule(event), start, endsAt, planned, after(20));
    expect(moved(null, after(24))).toBeNull();
    expect(moved(after(96), after(24))).toEqual(after(72));
    // It is due and was not sent yet, or its end came nearer than a day.
    expect(moved(after(30), after(6))).toEqual(after(6));
    expect(moved(after(30), after(24))).toEqual(after(20));
    expect(moved(after(30), null)).toBeNull();
    expect(moved(null, after(24), 'standing.paused')).toEqual(after(24));
  });
  it('of an fyi are none', () => {
    expect(ladder('standing.released', new Date(start.getTime() + 72 * hour), 1)).toEqual([null]);
  });
  it('are counted from the date it was left until, once that came', () => {
    const until = at('2027-01-15T09:00');
    const notice = { created_at: start, snoozed_until: until };
    expect(startOf(notice, at('2027-01-14T09:00'))).toEqual(start);
    expect(startOf(notice, until)).toEqual(until);
  });
});

describe('quiet hours', () => {
  const quiet = { quiet_from: '22:00', quiet_until: '07:30', zone: 'Europe/Berlin' };

  it('over midnight end on the next morning, in the zone of the person', () => {
    expect(afterQuiet(at('2027-01-12T20:59'), quiet)).toEqual(at('2027-01-12T20:59'));
    expect(afterQuiet(at('2027-01-12T21:00'), quiet)).toEqual(at('2027-01-13T06:30'));
    expect(afterQuiet(at('2027-01-13T06:29'), quiet)).toEqual(at('2027-01-13T06:30'));
    expect(afterQuiet(at('2027-01-13T06:30'), quiet)).toEqual(at('2027-01-13T06:30'));
  });
  it('inside one day, and none set', () => {
    const noon = { quiet_from: '12:00', quiet_until: '14:00', zone: 'UTC' };
    expect(afterQuiet(at('2027-01-12T13:00'), noon)).toEqual(at('2027-01-12T14:00'));
    expect(afterQuiet(at('2027-01-12T14:00'), noon)).toEqual(at('2027-01-12T14:00'));
    const none = { quiet_from: null, quiet_until: null, zone: 'UTC' };
    expect(afterQuiet(at('2027-01-12T03:00'), none)).toEqual(at('2027-01-12T03:00'));
  });
  it('end at the hour of the clock on the night that it changes', () => {
    // On 28 March 2027 the clock in Berlin goes from 2 to 3.
    expect(afterQuiet(at('2027-03-27T21:30'), quiet)).toEqual(at('2027-03-28T05:30'));
  });
});

it('gives the last and the next time of day in a zone', () => {
  const kolkata = 'Asia/Kolkata';
  expect(lastTime(at('2027-01-12T01:29'), kolkata, 7 * 60)).toEqual(at('2027-01-11T01:30'));
  expect(lastTime(at('2027-01-12T01:30'), kolkata, 7 * 60)).toEqual(at('2027-01-12T01:30'));
  expect(nextTime(at('2027-01-12T01:30'), kolkata, 7 * 60)).toEqual(at('2027-01-13T01:30'));
  // A time that the clock skips is the first moment after it.
  expect(momentOf({ date: '2027-03-28', minutes: 150 }, 'Europe/Berlin')).toEqual(at('2027-03-28T01:30'));
});

it('mails a needs_you 48 hours before its end, or at once inside them', () => {
  expect(emailTime(start, new Date(start.getTime() + 96 * hour))).toEqual(
    new Date(start.getTime() + 48 * hour),
  );
  expect(emailTime(start, new Date(start.getTime() + 10 * hour))).toEqual(start);
  expect(emailTime(start, null)).toBeNull();
  expect(emailTime(start, start)).toBeNull();
});

it('tries a mail for a day and a push for an hour', () => {
  expect(nextTry('email', start, start)).toEqual(new Date(start.getTime() + 60_000));
  expect(nextTry('email', start, new Date(start.getTime() + 23 * hour))).not.toBeNull();
  expect(nextTry('email', start, new Date(start.getTime() + 24 * hour))).toBeNull();
  expect(nextTry('push', start, new Date(start.getTime() + hour))).toBeNull();
});
