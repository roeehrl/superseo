/** Proposing, giving and declining a standing approval, around the rules of `domain/release/standing.ts`. */
import { guardrailCheck } from '@superseo/api-contract/manifest/guardrails';
import {
  type StandingKind,
  standingKind,
  standingLimits,
} from '@superseo/api-contract/manifest/standing-kinds';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { Would } from '../../declare.ts';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { checkApprover, signedIn } from '../release/approvers.ts';
import { sendingStates } from '../release/fit.ts';
import {
  declineStanding,
  describeScope,
  describeStanding,
  deskOf,
  giveStanding,
  proposeStanding,
  readScope,
  type StandingRow,
  shownHash,
  showsHash,
} from '../release/index.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { examplesOf, fillExamples, missingExamples, pickExamples } from './examples.ts';
import { checkPossible } from './held-by.ts';
import { capsGiven, scopeInput } from './preview.ts';
import { capsOf, findStanding, readingDesk, type ShownStanding, showStanding } from './standings.ts';
import { startExamples } from './start-examples.ts';

const day = 86_400_000;

/** Its name in the audit log and in an event: the kind, and never what the proposer wrote. */
export const nameOf = (row: StandingRow): string => row.kind.replaceAll('_', ' ');

export async function propose(
  ctx: WriteContext,
  input: MainInput<'standing.propose'>,
): Promise<Wire<MainData<'standing.propose'>>> {
  const desk = deskOf(ctx);
  const scope = scopeInput(input);
  const described = await describeScope(desk, scope);
  await checkPossible(ctx, {
    kind: input.kind,
    route: described.route,
    venue_id: input.venue_id ?? null,
    account_id: input.account_id ?? null,
    mailbox_id: input.mailbox_id ?? null,
  });
  const examples =
    input.examples ??
    (await pickExamples(ctx, {
      product_id: input.product_id,
      venue_id: input.venue_id ?? null,
      account_id: input.account_id ?? null,
      mailbox_id: input.mailbox_id ?? null,
      read: readScope(input.kind, described.scope),
    }));
  const { row: proposed, is_new } = await proposeStanding(desk, {
    ...scope,
    caps: capsGiven(input.caps),
    budget_cents: input.budget_cents,
    ...(input.ends_at === undefined ? {} : { ends_at: new Date(input.ends_at) }),
    ...(input.hold_minutes === undefined ? {} : { hold_minutes: input.hold_minutes }),
    examples,
    reason: input.reason,
  });
  // The same scope again takes up the drafts that were made since: without three nobody could ever give it.
  const filled = is_new ? null : await fillExamples(desk, proposed, input.examples);
  const row = filled ?? proposed;
  const examples_missing = missingExamples(row.examples as unknown as unknown[]);
  const examples_started = await startExamples(ctx, row, examples_missing);
  if (is_new || filled !== null || examples_started > 0) {
    ctx.record({ kind: 'standing_approval', id: row.id, name: nameOf(row), product_id: row.product_id });
    ctx.audit({
      reason: input.reason,
      details: {
        kind: row.kind,
        fingerprint: shownHash(row.fingerprint),
        ...(is_new ? {} : { examples_missing, examples_started }),
      },
    });
  } else {
    ctx.unchanged();
  }
  return { standing_approval: await showStanding(ctx, row), is_new, examples_missing, examples_started };
}

/** Nothing leaves from an account or a mailbox that is stopped, so nobody gives a yes for one. */
export async function checkSource(ctx: ReadContext, row: StandingRow): Promise<void> {
  if (row.account_id !== null) {
    const account = await ctx.trx
      .selectFrom('accounts')
      .select(['standing', 'paused_at'])
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.account_id)
      .executeTakeFirst();
    if (account === undefined) throw refuse.notFound('account');
    if (account.paused_at !== null) throw refuse.state('paused', 'The account is paused.', 'account.resume');
    if (account.standing === 'limited' || account.standing === 'restricted') {
      throw refuse.state(account.standing, 'The account still has its warning.', 'account.standing_report');
    }
  }
  if (row.mailbox_id !== null) {
    const mailbox = await ctx.trx
      .selectFrom('mailboxes')
      .select('state')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', row.mailbox_id)
      .executeTakeFirst();
    if (mailbox === undefined) throw refuse.notFound('mailbox');
    if (!sendingStates.includes(mailbox.state)) {
      throw refuse.state(
        mailbox.state.replaceAll('_', ' '),
        'The mailbox is not sending.',
        'outreach.mailbox_resume',
      );
    }
  }
}

/** What a place allows may have become less since a scope was proposed or given. */
export function checkCaps(
  row: StandingRow,
  ceiling: { readonly per_day: number; readonly per_week: number } | null,
): void {
  const caps = capsOf(row.caps);
  for (const key of ['per_day', 'per_week'] as const) {
    const cap = caps[key];
    if (cap === null || ceiling === null || cap <= ceiling[key]) continue;
    throw refuse.guardrail(
      'pacing',
      `caps.${key} is at most ${ceiling[key]} here: ${standingKind(row.kind as StandingKind).cap_ceiling}.`,
    );
  }
}

/** An end that a yes sets: ahead, and not too far. */
export function checkEnd(ctx: ReadContext, ends: Date): void {
  if (ends <= ctx.now) throw refuse.invalid('ends_at', 'A date ahead. It always ends.');
  if (ends.getTime() > ctx.now.getTime() + standingLimits.max_days * day) {
    throw refuse.invalid('ends_at', `At most ${standingLimits.max_days} days ahead.`);
  }
}

export const dayOf = async (ctx: ReadContext, at: Date): Promise<string> =>
  localTime(at, await zoneOf(ctx.trx, ctx.orgId)).date;

/** The three drafts that a person judges it by. Proposing the scope again takes up those that were made since. */
async function checkExamples(ctx: ReadContext, row: StandingRow): Promise<void> {
  const examples = await examplesOf(ctx, row);
  if (examples.length !== standingLimits.examples) {
    throw refuse.state(
      'proposed',
      `It has ${examples.length} of its ${standingLimits.examples} example drafts. Propose the same scope again once the others are made: it takes them up.`,
      'standing.propose',
    );
  }
  const found = examples.flatMap(({ checks }) => checks).find(({ stands }) => stands !== 'pass');
  if (found !== undefined) {
    throw refuse.guardrail(
      found.check,
      `One of its example drafts no longer passes the check ${guardrailCheck(found.check).name}. Propose the same scope again: it takes up a newer one.`,
      { operation: 'standing.propose', screen: 'StandingApprovalDetail' },
    );
  }
}

/** The name of the person whose yes it is, as the question before it says it. */
export async function nameOfPerson(ctx: ReadContext, membershipId: string): Promise<string> {
  const by = { by: membershipId };
  return (await actorsOf(ctx, [by]))(by)?.name ?? 'you';
}

/** What giving it would do. It refuses what giving it refuses: `giveStanding` of the release rule. */
export async function wouldGive(ctx: ReadContext, input: MainInput<'standing.give'>): Promise<Would> {
  const desk = readingDesk(ctx);
  const person = signedIn(desk, 'StandingApprovalDetail');
  const row = await findStanding(ctx, input.standing_approval_id);
  if (row.state !== 'proposed') {
    throw refuse.state(
      row.state,
      'Only a proposed one can be given. Propose the scope again.',
      'standing.propose',
    );
  }
  if (!showsHash(input.fingerprint, row.fingerprint)) {
    throw new ChangedApprovalError(
      row.id,
      'The page showed another fingerprint. Open it again.',
      'standing.get',
    );
  }
  await checkPossible(ctx, row);
  const { sentence, fingerprint, cap_ceiling } = await describeStanding(desk, row);
  if (fingerprint !== row.fingerprint) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not the scope that was proposed.',
      'standing.propose',
    );
  }
  await checkApprover(desk, person, row);
  const ends = input.ends_at === undefined ? row.ends_at : new Date(input.ends_at);
  checkCaps(row, cap_ceiling);
  checkEnd(ctx, ends);
  await checkSource(ctx, row);
  await checkExamples(ctx, row);
  return {
    what: `${await nameOfPerson(ctx, person.id)} gives it: until ${await dayOf(ctx, ends)} the platform lets this out by itself: ${sentence} The fingerprint of this scope is ${shownHash(row.fingerprint)}. You can pause or end it at any moment.`,
    cost_micros: Number(row.budget_cents) * 10_000,
  };
}

export async function give(ctx: WriteContext, input: MainInput<'standing.give'>): Promise<ShownStanding> {
  const before = await findStanding(ctx, input.standing_approval_id);
  // The second step refuses what the first one does, in the same words.
  await wouldGive(ctx, input);
  const row = await giveStanding(deskOf(ctx), {
    id: before.id,
    fingerprint: input.fingerprint,
    ...(input.ends_at === undefined ? {} : { ends_at: new Date(input.ends_at) }),
  });
  ctx.record({ kind: 'standing_approval', id: row.id, name: nameOf(row), product_id: row.product_id });
  ctx.audit({
    details: { kind: row.kind, fingerprint: shownHash(row.fingerprint), ends_at: row.ends_at.toISOString() },
  });
  return showStanding(ctx, row);
}

export async function decline(
  ctx: WriteContext,
  input: MainInput<'standing.decline'>,
): Promise<ShownStanding> {
  const before = await findStanding(ctx, input.standing_approval_id);
  const row = await declineStanding(deskOf(ctx), { id: before.id, reason: input.reason });
  ctx.record({ kind: 'standing_approval', id: row.id, name: nameOf(row), product_id: row.product_id });
  ctx.audit({ reason: input.reason, details: { kind: row.kind } });
  return showStanding(ctx, row);
}
