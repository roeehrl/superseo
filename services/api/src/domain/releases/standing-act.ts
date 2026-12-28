/** Renewing, tightening, pausing, resuming and ending, around the rules of `domain/release/standing.ts`. */
import { standingLimits, standingTripRule } from '@superseo/api-contract/manifest/standing-kinds';
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import type { StandingTripKey } from '@superseo/api-contract/ports';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { Would } from '../../declare.ts';
import { checkApprover, signedIn } from '../release/approvers.ts';
import {
  describeStanding,
  deskOf,
  endStanding,
  markRuleRead,
  pauseStanding,
  renewStanding,
  resumeStanding,
  type StandingRow,
  tightenStanding,
} from '../release/index.ts';
import { budgetSpent } from '../release/standing-stop.ts';
import { changesSince } from '../venues/entry.ts';
import { checkPossible } from './held-by.ts';
import { capsGiven } from './preview.ts';
import { checkCaps, checkEnd, checkSource, dayOf, nameOf, nameOfPerson } from './standing-change.ts';
import { capsOf, findStanding, readingDesk, type ShownStanding, showStanding } from './standings.ts';

const day = 86_400_000;
const microsOf = (cents: string | number | bigint): number => Number(cents) * 10_000;

/** Names the record of the change, and answers it as it is now. */
function done(
  ctx: WriteContext,
  row: StandingRow,
  details: Readonly<Record<string, unknown>>,
  reason?: string,
): Promise<ShownStanding> {
  ctx.record({ kind: 'standing_approval', id: row.id, name: nameOf(row), product_id: row.product_id });
  ctx.audit({ ...(reason === undefined ? {} : { reason }), details: { kind: row.kind, ...details } });
  return showStanding(ctx, row);
}

/** What renewing it would do. It refuses what renewing it refuses: `renewStanding` of the release rule. */
export async function wouldRenew(ctx: ReadContext, input: MainInput<'standing.renew'>): Promise<Would> {
  const desk = readingDesk(ctx);
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await findStanding(ctx, input.standing_approval_id);
  if (row.state !== 'active' && row.state !== 'paused') {
    throw refuse.state(row.state, 'It is over. Propose the scope again.', 'standing.propose');
  }
  await checkApprover(desk, person, row);
  const ends =
    input.ends_at === undefined
      ? new Date(ctx.now.getTime() + standingLimits.default_days * day)
      : new Date(input.ends_at);
  checkEnd(ctx, ends);
  const { sentence } = await showStanding(ctx, row);
  const until = await dayOf(ctx, ends);
  const name = await nameOfPerson(ctx, person.id);
  return {
    what:
      row.state === 'paused'
        ? `${name} renews it: its end becomes ${until}, with the same scope and a new budget. It stays paused until you resume it: ${sentence}`
        : `${name} renews it: until ${until} the platform goes on letting this out by itself, with a new budget: ${sentence}`,
    cost_micros: microsOf(row.budget_cents),
  };
}

export async function renew(ctx: WriteContext, input: MainInput<'standing.renew'>): Promise<ShownStanding> {
  const before = await findStanding(ctx, input.standing_approval_id);
  const row = await renewStanding(deskOf(ctx), {
    id: before.id,
    ...(input.ends_at === undefined ? {} : { ends_at: new Date(input.ends_at) }),
  });
  return done(ctx, row, { ends_at_before: before.ends_at.toISOString(), ends_at: row.ends_at.toISOString() });
}

export async function tighten(
  ctx: WriteContext,
  input: MainInput<'standing.tighten'>,
): Promise<ShownStanding> {
  const before = await findStanding(ctx, input.standing_approval_id);
  const held = capsOf(before.caps);
  for (const key of ['per_day', 'per_week'] as const) {
    // A null asks for no cap at all, which is looser than any.
    if (input.caps?.[key] === null && held[key] !== null) {
      throw refuse.invalid(
        `caps.${key}`,
        'It can only become stricter, so a cap that holds is never taken out.',
      );
    }
  }
  const caps = capsGiven(input.caps ?? {});
  const { budget_cents, ends_at, hold_minutes } = input;
  const asksForCaps = Object.keys(caps).length > 0;
  if (!asksForCaps && budget_cents === undefined && ends_at === undefined && hold_minutes === undefined) {
    throw refuse.invalid('caps', 'Give a lower cap, a lower budget, an earlier end or a longer hold.');
  }
  const terms = (one: StandingRow) => ({
    caps: capsOf(one.caps),
    budget_cents: Number(one.budget_cents),
    ends_at: one.ends_at.toISOString(),
    hold_minutes: one.hold_minutes,
  });
  const now = terms(before);
  // Every value is the one that holds: nobody made it stricter, and the record does not say so.
  const isSame =
    (before.state === 'proposed' || before.state === 'active' || before.state === 'paused') &&
    (caps.per_day ?? now.caps.per_day) === now.caps.per_day &&
    (caps.per_week ?? now.caps.per_week) === now.caps.per_week &&
    (budget_cents ?? now.budget_cents) === now.budget_cents &&
    (ends_at === undefined || new Date(ends_at).getTime() === before.ends_at.getTime()) &&
    (hold_minutes ?? now.hold_minutes) === now.hold_minutes;
  if (isSame) {
    ctx.unchanged();
    return showStanding(ctx, before);
  }
  const row = await tightenStanding(deskOf(ctx), {
    id: before.id,
    ...(asksForCaps ? { caps } : {}),
    ...(budget_cents === undefined ? {} : { budget_cents }),
    ...(ends_at === undefined ? {} : { ends_at: new Date(ends_at) }),
    ...(hold_minutes === undefined ? {} : { hold_minutes }),
  });
  return done(ctx, row, { before: now, after: terms(row) }, input.reason);
}

export async function pause(ctx: WriteContext, input: MainInput<'standing.pause'>): Promise<ShownStanding> {
  const { id } = await findStanding(ctx, input.standing_approval_id);
  const row = await pauseStanding(deskOf(ctx), { id, ...reasonOf(input.reason) });
  return done(ctx, row, {}, input.reason);
}

export async function end(ctx: WriteContext, input: MainInput<'standing.end'>): Promise<ShownStanding> {
  const { id } = await findStanding(ctx, input.standing_approval_id);
  const row = await endStanding(deskOf(ctx), { id, ...reasonOf(input.reason) });
  return done(ctx, row, {}, input.reason);
}

const reasonOf = (reason: string | undefined) => (reason === undefined ? {} : { reason });

/** The place whose rule was tightened. An entry of a whole network is also the rule of its communities. */
const changedPlace = (row: StandingRow): string | null =>
  row.trip_record_kind === 'venue' ? row.trip_record_id : row.venue_id;

const said = (value: unknown): string =>
  value === null || value === undefined
    ? 'nothing'
    : typeof value === 'string'
      ? `"${value}"`
      : JSON.stringify(value);

/** The change that stopped it, field by field, so that who resumes it has read it. */
async function whatChanged(ctx: ReadContext, row: StandingRow): Promise<string> {
  const venueId = changedPlace(row);
  const place =
    venueId === null
      ? undefined
      : await ctx.trx
          .selectFrom('venues')
          .select(['id', 'name'])
          .where('id', '=', venueId)
          .executeTakeFirst();
  if (place === undefined) return 'The place is no longer in the rulebook.';
  const changes = await changesSince(ctx, [place.id], row.given_at ?? row.created_at);
  const stricter = (changes.get(place.id) ?? []).filter(({ what }) => what === 'tightened');
  const fields = stricter.flatMap(({ fields: changed }) =>
    changed.map(
      ({ field, before, after }) => `${field.replaceAll('_', ' ')} from ${said(before)} to ${said(after)}`,
    ),
  );
  return fields.length === 0
    ? `Read the entry of ${place.name} (${place.id}) as it is now.`
    : `The entry of ${place.name} (${place.id}) changed: ${fields.join('; ')}.`;
}

/** Why it stopped, what caused it, and what a person did about it since. */
async function whyStopped(ctx: ReadContext, row: StandingRow): Promise<string> {
  const on = row.paused_at === null ? '' : ` on ${await dayOf(ctx, row.paused_at)}`;
  if (row.trip === null) return `It was paused${on}: ${row.pause_reason ?? 'by hand'}.`;
  const { what } = standingTripRule(row.trip as StandingTripKey);
  if (row.trip === 'rule_changed' && row.rule_read_at === null) {
    return `It paused itself${on}: ${what}. ${await whatChanged(ctx, row)} By resuming it you say that you have read this.`;
  }
  const cause =
    row.trip_record_kind === null ? '' : ` The cause: ${row.trip_record_kind} ${row.trip_record_id}.`;
  const since =
    row.rule_read_at === null ? '' : ` The change was read on ${await dayOf(ctx, row.rule_read_at)}.`;
  return `It paused itself${on}: ${what}.${cause}${since}`;
}

/** What resuming it would do. It refuses what resuming it refuses: `resumeStanding` of the release rule. */
export async function wouldResume(ctx: ReadContext, input: MainInput<'standing.resume'>): Promise<Would> {
  const desk = readingDesk(ctx);
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await findStanding(ctx, input.standing_approval_id);
  if (row.state !== 'paused') {
    throw refuse.state(row.state, 'Only a paused one can be resumed.', 'standing.get');
  }
  await checkApprover(desk, person, row);
  if (row.ends_at <= ctx.now) throw refuse.expired('Its end has passed. Propose the scope again.');
  if (budgetSpent(row)) {
    throw refuse.budget('Its budget is spent. Renew it, or propose it with another budget.', {
      operation: 'standing.renew',
      screen: 'StandingApprovalDetail',
    });
  }
  await checkPossible(ctx, row);
  await checkSource(ctx, row);
  const { sentence, cap_ceiling } = await describeStanding(desk, row);
  checkCaps(row, cap_ceiling);
  return {
    what: `${await whyStopped(ctx, row)} Until ${await dayOf(ctx, row.ends_at)} the platform lets this out by itself again: ${sentence}`,
    cost_micros: Math.max(0, microsOf(row.budget_cents) - microsOf(row.spent_cents)),
  };
}

export async function resume(ctx: WriteContext, input: MainInput<'standing.resume'>): Promise<ShownStanding> {
  const before = await findStanding(ctx, input.standing_approval_id);
  // The second step refuses what the first one does, in the same words.
  await wouldResume(ctx, input);
  const venueId = changedPlace(before);
  if (before.trip === 'rule_changed' && before.rule_read_at === null && venueId !== null) {
    // The first step showed the changed rule, so the yes of this person says that it was read.
    await markRuleRead(deskOf(ctx), before.id);
  }
  const row = await resumeStanding(deskOf(ctx), before.id);
  return done(ctx, row, { trip: before.trip, paused_at: before.paused_at?.toISOString() ?? null });
}
