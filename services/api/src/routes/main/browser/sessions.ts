/** The sessions of `browser`: looking at them, opening one and closing one. Chapter 21 sections 14 and 14.1. */
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/browser';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { doorOf } from '../../../domain/browser/door.ts';
import { type Opening, resolveOpening, type TaskToOpen } from '../../../domain/browser/opening.ts';
import {
  allowList,
  googleSsoAddresses,
  openWebWaitsFor,
  readPlaces,
  sessionOfAccount,
  signedInWaitsFor,
  ssoAddressesForAccount,
  switchesOf,
  type WaitsFor,
} from '../../../domain/browser/places.ts';
import {
  findSession,
  isOver,
  type SessionRow,
  sessionNow,
  showSession,
  showSessions,
} from '../../../domain/browser/records.ts';
import { asksWhetherSent } from '../../../domain/browser/settling.ts';
import { leaveSignIn, mayLiveInCloud, needsRunner } from '../../../domain/browser/sign-ins.ts';
import { deskOf, follow } from '../../../domain/release/desk.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** The tabs of `Accounts`. A session that waits for its turn is under "running". */
const tabs = {
  needs_you: ['handoff'],
  running: ['queued', 'starting', 'running', 'closing'],
  finished: ['finished'],
  stopped: ['stopped', 'failed'],
} as const;

const label = (session: Pick<SessionRow, 'kind' | 'goal'>): string =>
  session.goal === '' ? `A ${session.kind.replaceAll('_', ' ')} session` : session.goal.slice(0, 120);

/* -------------------------------------------------------------------------------- what is to be opened */

async function findAccount(ctx: ReadContext, id: string) {
  const account = await ctx.trx
    .selectFrom('accounts')
    .select(['id', 'handle', 'venue_id', 'runs_on', 'paused_at', 'removed_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    // Two sessions of one account at once are told apart here, before the lock of the account.
    .forUpdate()
    .executeTakeFirst();
  if (account === undefined || account.removed_at !== null) throw refuse.notFound('account');
  return account;
}
type Account = Awaited<ReturnType<typeof findAccount>>;

/** The addresses that the work itself names. The place adds its own. */
async function addressesOf(ctx: ReadContext, task: TaskToOpen | null, payload: unknown): Promise<string[]> {
  const found: string[] = [];
  if (typeof payload === 'object' && payload !== null && 'address' in payload) {
    found.push(String(payload.address));
  }
  if (task === null) return found;
  if (task.opportunity_id !== null) {
    const thread = await ctx.trx
      .selectFrom('opportunities')
      .select('url')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', task.opportunity_id)
      .executeTakeFirst();
    if (thread !== undefined) found.push(thread.url);
  }
  const placements = await ctx.trx
    .selectFrom('placements')
    .select('url')
    .where('org_id', '=', ctx.orgId)
    .where('task_id', '=', task.id)
    .execute();
  found.push(...placements.map(({ url }) => url));
  if (found.length > 0 || task.venue_id !== null) return found;
  // A task with no place of its own is about the product's own pages, such as its site or its store entry.
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', task.product_id)
    .where('kind', 'in', ['site', 'store_listing'])
    .where('removed_at', 'is', null)
    .where('url', 'is not', null)
    .execute();
  return sources.flatMap(({ url }) => (url === null ? [] : [url]));
}

/* -------------------------------------------------------------------------------------------- opening */

type NewSession = Pick<SessionRow, 'kind' | 'allow_list'> &
  Partial<
    Pick<
      SessionRow,
      | 'task_id'
      | 'product_id'
      | 'account_id'
      | 'profile_id'
      | 'approval_id'
      | 'goal'
      | 'start_after'
      | 'place'
      | 'runner_id'
      | 'runner_offline_since'
    >
  > & { waits_for: WaitsFor | null };

async function queue(ctx: WriteContext, values: NewSession) {
  const session = await ctx.trx
    .insertInto('browser_sessions')
    .values({
      ...values,
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      queued_at: ctx.now,
      opened_by: ctx.who.membership_id,
      opened_via_login_id: ctx.who.login_id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await ctx.created({
    table: 'browser_sessions',
    id: session.id,
    state: session.state,
    product_id: session.product_id,
  });
  ctx.record({
    kind: 'browser_session',
    id: session.id,
    name: label(session),
    product_id: session.product_id,
  });
  return showSession(ctx, session);
}

/** The profile of the account in this place, which the sign-in will fill. */
async function profileToSignIn(
  ctx: WriteContext,
  account: Account,
  at: { place: 'cloud' | 'runner'; runner_id: string | null },
): Promise<string> {
  const held = await ctx.trx
    .selectFrom('browser_profiles')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', account.id)
    .where('place', '=', at.place)
    .where('runner_id', 'is not distinct from', at.runner_id)
    .forUpdate()
    .executeTakeFirst();
  if (held === undefined) {
    const { id, state } = await ctx.trx
      .insertInto('browser_profiles')
      .values({ id: ctx.ids.next(), org_id: ctx.orgId, account_id: account.id, ...at, state_at: ctx.now })
      .returning(['id', 'state'])
      .executeTakeFirstOrThrow();
    await ctx.created({ table: 'browser_profiles', id, state });
    return id;
  }
  if (held.state === 'ready') {
    throw refuse.state(
      'signed in',
      'The account has a sign-in in this place already. Reset it to sign in again.',
      'browser.profile_reset',
    );
  }
  if (held.state === 'needs_sign_in') {
    await ctx.transition({
      table: 'browser_profiles',
      id: held.id,
      from: ['needs_sign_in'],
      to: 'signing_in',
      set: { state_reason: null },
    });
  }
  return held.id;
}

/** 21 section 14.1: a person signs in, in the place where the profile will live. */
async function openSignIn(
  ctx: WriteContext,
  input: Opening,
  at: NonNullable<Opening['sign_in_at']>,
  on: ReadonlyMap<string, string>,
) {
  if (ctx.who.membership_id === null) {
    throw refuse.role('member', 'A sign-in is started by a member, who then signs in.');
  }
  if (input.account_id == null) throw refuse.invalid('account_id', 'Name the account that signs in.');
  const account = await findAccount(ctx, input.account_id);
  if (at.place === 'cloud' && !on.has('cloud_signed_in')) {
    throw refuse.paused(
      'Signed-in sessions in the cloud are off for this organization. Sign in on a runner.',
      { operation: 'runner.list' },
    );
  }
  if (at.place === 'cloud') mayLiveInCloud(account);
  const runner_id = at.place === 'runner' ? at.runner_id : null;
  if (runner_id !== null) await needsRunner(ctx, runner_id);
  const waiting = await ctx.trx
    .selectFrom('browser_sessions')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', account.id)
    .where('kind', '=', 'sign_in')
    .where('state', '=', 'queued')
    .executeTakeFirst();
  const other = (await sessionOfAccount(ctx, account.id)) ?? waiting;
  if (other !== undefined) {
    throw refuse.state(
      other.state,
      other.state === 'queued'
        ? 'A sign-in of the account waits for its place already. Close it to sign in somewhere else.'
        : 'The account already has a session. Let it end first.',
      'browser.session_list',
    );
  }
  const places = await readPlaces(ctx, [account.venue_id]);
  return queue(ctx, {
    kind: 'sign_in',
    allow_list: allowList(places, googleSsoAddresses, doorOf(ctx).platform_hosts),
    account_id: account.id,
    profile_id: await profileToSignIn(ctx, account, { place: at.place, runner_id }),
    goal: input.goal ?? `Sign in as ${account.handle}`,
    place: at.place,
    runner_id,
    waits_for: at.place === 'cloud' ? await openWebWaitsFor(ctx) : null,
  });
}

async function open(ctx: WriteContext, input: Opening) {
  const { on } = await switchesOf(ctx);
  if (on.has('kill.browser')) {
    throw refuse.paused('No browser session starts for now. What waits is tried again when it goes on.');
  }
  if (input.sign_in_at !== undefined) return openSignIn(ctx, input, input.sign_in_at, on);

  const opening = await resolveOpening(ctx, input);
  const { task, named, account_id: accountId, product_id: productId } = opening;
  const account = accountId === null ? null : await findAccount(ctx, accountId);
  if (account !== null && account.paused_at !== null) {
    throw refuse.paused('The account is paused.', { operation: 'account.resume', screen: 'Accounts' });
  }
  if (named !== null) {
    const same = await ctx.trx
      .selectFrom('browser_sessions')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('approval_id', '=', named.id)
      .where('state', 'in', ['queued', 'starting', 'running', 'handoff'])
      .executeTakeFirst();
    // One approved item has one session. The queue and the supervisor may both ask for it.
    if (same !== undefined) {
      ctx.unchanged();
      return showSession(ctx, same);
    }
  }
  const places = await readPlaces(ctx, [opening.venue_id, opening.account_venue_id]);
  if (input.venue_id != null && !places.some(({ id }) => id === input.venue_id)) {
    throw refuse.notFound('place');
  }
  const addresses = await addressesOf(ctx, task, named?.payload);
  const ssoAddresses = await ssoAddressesForAccount(ctx.trx, ctx.orgId, accountId);
  const leavesLater = named?.leaves_at != null && named.leaves_at > ctx.now ? named.leaves_at : null;
  const waits =
    account === null
      ? { waits_for: await openWebWaitsFor(ctx) }
      : await signedInWaitsFor(ctx, account, on.has('cloud_signed_in'));
  const isLocked = account !== null && (await sessionOfAccount(ctx, account.id)) !== undefined;
  return queue(ctx, {
    kind: account === null ? 'open_web' : 'signed_in',
    allow_list: allowList(places, [...addresses, ...ssoAddresses], doorOf(ctx).platform_hosts),
    task_id: task?.id ?? named?.task_id ?? null,
    product_id: productId,
    account_id: accountId,
    approval_id: named?.id ?? null,
    goal: input.goal ?? task?.title ?? '',
    start_after: leavesLater,
    ...waits,
    waits_for: leavesLater !== null ? 'start_after' : isLocked ? 'account' : waits.waits_for,
  });
}

/* -------------------------------------------------------------------------------------------- closing */

/**
 * "Stop the session" while it is held (18b section 6.3): the hand-off ends, the profile is written back and
 * the task stays in the queue. The one who has the keyboard may do it, and any member while nobody has.
 */
async function stopHeld(ctx: WriteContext, session: SessionRow, note: string | null): Promise<void> {
  const { membership_id, login_id } = ctx.who;
  const handoff = await ctx.trx
    .selectFrom('handoffs')
    .select(['id', 'state', 'taken_by'])
    .where('org_id', '=', ctx.orgId)
    .where('session_id', '=', session.id)
    .where('state', 'in', ['open', 'taken'])
    .forUpdate()
    .executeTakeFirst();
  const isTheirs = handoff?.taken_by === membership_id && login_id === null;
  if (membership_id === null || (handoff?.state === 'taken' && !isTheirs)) {
    throw refuse.state(
      'held for a person',
      handoff?.state === 'taken'
        ? 'Another person has the keyboard, and hands it back or stops it.'
        : 'A person takes the hand-off or stops the session. One that nobody takes closes after 60 minutes.',
      'browser.handoff_list',
    );
  }
  const desk = deskOf(ctx);
  if (handoff !== undefined) {
    await follow(desk, 'handoffs', handoff.id, { from: ['open', 'taken'], to: 'cancelled' });
  }
  await follow(desk, 'browser_sessions', session.id, {
    from: ['handoff'],
    to: 'closing',
    set: {
      ends_as: 'stopped',
      end_reason: 'person_stopped',
      end_detail: note,
      closed_by: membership_id,
      closed_via_login_id: login_id,
    },
    event: 'session.closing',
  });
  await leaveSignIn(ctx, session.profile_id, 'The sign-in was stopped');
  ctx.record({
    kind: 'browser_session',
    id: session.id,
    name: label(session),
    product_id: session.product_id,
  });
}

/**
 * One that waits for its turn or for a runner that is off is ended at once: there is no browser to close. The
 * account is free again, and an approved item that it was to carry out waits for the next session.
 */
async function stopQueued(ctx: WriteContext, session: SessionRow, note: string | null): Promise<void> {
  const { membership_id, login_id } = ctx.who;
  await ctx.transition({
    table: 'browser_sessions',
    id: session.id,
    from: ['queued'],
    to: 'stopped',
    set: {
      ends_as: 'stopped',
      end_reason: membership_id === null ? 'operator_closed' : 'person_stopped',
      end_detail: note,
      closed_by: membership_id,
      closed_via_login_id: login_id,
    },
  });
  if (session.kind === 'sign_in') await leaveSignIn(ctx, session.profile_id, 'The sign-in was stopped');
  ctx.record({
    kind: 'browser_session',
    id: session.id,
    name: label(session),
    product_id: session.product_id,
  });
}

async function close(ctx: WriteContext, input: MainInput<'browser.session_close'>) {
  const session = await findSession(ctx, input.session_id, true);
  if (session.state === 'closing' || isOver(session)) {
    ctx.unchanged();
    return showSession(ctx, session);
  }
  if (session.state === 'handoff') {
    await stopHeld(ctx, session, input.note ?? null);
    return sessionNow(ctx, session.id);
  }
  if (session.state === 'queued') {
    await stopQueued(ctx, session, input.note ?? null);
    return sessionNow(ctx, session.id);
  }
  if (session.state !== 'running') {
    throw refuse.state(session.state, 'It is starting. Close it once it runs.', 'browser.session_get');
  }
  const byAgent = ctx.who.membership_id === null;
  await ctx.transition({
    table: 'browser_sessions',
    id: session.id,
    from: ['running'],
    to: 'closing',
    set: {
      ends_as: byAgent || input.goal_met === true ? 'finished' : 'stopped',
      end_reason: input.goal_met === true ? 'goal_met' : byAgent ? 'operator_closed' : 'person_stopped',
      end_detail: input.note ?? null,
      closed_by: ctx.who.membership_id,
      closed_via_login_id: ctx.who.login_id,
    },
  });
  ctx.record({
    kind: 'browser_session',
    id: session.id,
    name: label(session),
    product_id: session.product_id,
  });
  return sessionNow(ctx, session.id);
}

export const sessions = mainPart(contracts, {
  'browser.session_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const after = readCursor(input.cursor);
      const productId = input.product_id ?? ctx.productId;
      const rows = await ctx.trx
        .selectFrom('browser_sessions')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .$if(productId !== null, (query) => query.where('product_id', '=', productId))
        .$if(input.account_id !== undefined, (query) =>
          query.where('account_id', '=', input.account_id ?? null),
        )
        .$if(input.task_id !== undefined, (query) => query.where('task_id', '=', input.task_id ?? null))
        .$if(input.runner_id !== undefined, (query) => query.where('runner_id', '=', input.runner_id ?? null))
        .$if(input.sessions !== undefined, (query) =>
          query.where('state', 'in', tabs[input.sessions ?? 'running']),
        )
        .where(isAfter('created_at', 'id', after))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const show = await showSessions(ctx, rows.slice(0, input.limit));
      return toPage(rows, input.limit, (row) => [row.created_at, row.id], show);
    },
  },

  'browser.session_get': {
    async run(ctx, input) {
      const session = await findSession(ctx, input.session_id);
      return {
        ...(await showSession(ctx, session)),
        asks_whether_sent: session.state === 'handoff' && (await asksWhetherSent(ctx, session.id)),
      };
    },
  },

  'browser.session_open': {
    async acts_on(ctx, input) {
      if (input.sign_in_at !== undefined) {
        return { product_id: input.product_id ?? null, account_id: input.account_id ?? null };
      }
      const { product_id, venue_id, account_id } = await resolveOpening(ctx, input);
      return { product_id, venue_id, account_id };
    },
    run: open,
  },

  'browser.session_close': { run: close },
});
