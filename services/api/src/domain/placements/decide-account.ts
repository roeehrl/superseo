/**
 * What a person saw happen to an account, and whether work goes on from it: chapter 13 section 5.5, chapter 23
 * section 8 and chapter 18b section 3.2.
 */
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/account';
import type { MachinePort } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { browserRuleShape } from '@superseo/guardrails/shapes';
import type { ReadContext, WriteContext } from '../../context.ts';
import { failSession, lockSession } from '../browser/session-ends.ts';
import { some } from '../products/find.ts';
import { follow } from '../release/desk.ts';
import { tripStanding } from '../release/trips.ts';
import { runwayJob } from '../runway/index.ts';
import { readAgainAfter } from '../venues/requests.ts';
import { findAccount, mustBeKept } from './accounts.ts';
import { asideOf } from './aside.ts';
import { askForReading, recorded } from './change-account.ts';
import { type AccountRow, pacesOf } from './pace.ts';
import { activityOf } from './stopped.ts';
import { askForLook, endLooks, heldTasks, holdTasks, releaseTasks } from './waiting.ts';

type Operations = (typeof contracts)['operations'];
type ReportInput = InputOf<Operations['account.standing_report']>;
type CodeInput = InputOf<Operations['account.code_source_set']>;
type Saw = ReportInput['saw'];

const update = (ctx: WriteContext, id: string, values: Record<string, unknown>) =>
  ctx.trx.updateTable('accounts').set(values).where('org_id', '=', ctx.orgId).where('id', '=', id).execute();

const saysSeen: Readonly<Record<Saw, string>> = {
  warning: 'A person saw a warning',
  hold: 'A person saw that a post was held',
  restriction: 'A person saw a restriction',
  verification: 'The network asked to verify that it is human',
  all_well: 'A person saw that nothing holds it back',
};

/** A restriction stays one, whatever else is seen, until a person or a reading says that it is over. */
function standingAfter(standing: string, saw: Saw): string {
  if (saw === 'all_well') return standing === 'limited' || standing === 'restricted' ? 'good' : standing;
  return saw === 'restriction' || standing === 'restricted' ? 'restricted' : 'limited';
}

export async function reportStanding(ctx: WriteContext, { account_id, saw, note }: ReportInput) {
  const account = await findAccount(ctx, account_id, true);
  mustBeKept(account);
  const standing = standingAfter(account.standing, saw);
  const set = {
    standing_reason: note === undefined ? saysSeen[saw] : `${saysSeen[saw]}: ${note}`,
    standing_at: ctx.now,
    ...(saw === 'all_well'
      ? {}
      : { recent_activity: json({ ...activityOf(account), warned_at: ctx.now.toISOString() }) }),
  };
  recorded(ctx, account);
  if (standing === account.standing) await update(ctx, account.id, set);
  else
    await ctx.transition({
      table: 'accounts',
      id: account.id,
      from: [account.standing],
      to: standing,
      set,
    });
  // The next reading says whether the network sees it the same way.
  await askForReading(ctx, account.id);
  ctx.audit({ ...(note === undefined ? {} : { reason: note }), details: { saw, standing } });
  if (saw === 'all_well') return { standing_approvals_paused: [], tasks_held: 0 };
  const about = { kind: 'account', id: account.id };
  const { paused } = await tripStanding(asideOf(ctx), 'account_warning', about);
  const tasks_held = await holdTasks(ctx, account.id, 'warned');
  await askForLook(ctx, account, `${saysSeen[saw]}. Its tasks wait until you decide.`);
  // Its network may have new rules (16 section 12).
  await readAgainAfter(ctx, account.venue_id, 'account_warning');
  await ctx.enqueue(runwayJob(ctx.orgId));
  return { standing_approvals_paused: paused, tasks_held };
}

/* ------------------------------------------------------------------------------------ pause and resume */

/**
 * A session that is starting can only fail (21 section 14), and it has done nothing yet. A browser that still
 * comes up for it can do nothing: the platform answers no question of a session that is over.
 */
const endedByPause = (ctx: WriteContext, set: Readonly<Record<string, unknown>>): MachinePort<Trx> => ({
  async transition(_call, { table, id, to, event }) {
    const row = await follow(asideOf(ctx), table, id, {
      from: ['starting'],
      to,
      set,
      ...(event === undefined ? {} : { event, params: { reason: set.end_reason } }),
    });
    if (row === null) throw new Error(`The ${table} row ${id} changed while it was locked`);
    return { from: 'starting', to, row, event: null };
  },
  created() {
    throw new Error('A pause makes no record');
  },
});

/**
 * Ends the sessions that work for the account, also one that is starting and one that is held: it would go on
 * once the person hands it back, whoever has the keyboard now. A sign-in is the person's own, and goes on.
 */
async function stopSessions(ctx: WriteContext, accountId: string): Promise<number> {
  const desk = asideOf(ctx);
  const sessions = await ctx.trx
    .selectFrom('browser_sessions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', accountId)
    .where('kind', '!=', 'sign_in')
    .where('state', 'in', ['queued', 'starting', 'running', 'handoff'])
    .orderBy('id')
    .execute();
  const set = {
    ends_as: 'stopped',
    end_reason: 'person_stopped',
    end_detail: 'Its account was paused',
    closed_by: ctx.who.membership_id,
    closed_via_login_id: ctx.who.login_id,
  };
  let stopped = 0;
  for (const { id } of sessions) {
    // Its broker may have moved it since, so the state is read under the lock.
    const session = await lockSession(ctx.port, id);
    if (session === undefined || !['queued', 'starting', 'running', 'handoff'].includes(session.state))
      continue;
    stopped += 1;
    if (session.state === 'starting') {
      await failSession({ call: desk.call, machines: endedByPause(ctx, set) }, id, {
        reason: 'switch',
        detail: set.end_detail,
        cookies_changed: false,
      });
      continue;
    }
    if (session.state === 'handoff') {
      const held = await ctx.trx
        .selectFrom('handoffs')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('session_id', '=', id)
        .where('state', 'in', ['open', 'taken'])
        .execute();
      for (const handoff of held)
        await follow(desk, 'handoffs', handoff.id, { from: ['open', 'taken'], to: 'cancelled' });
    }
    const isQueued = session.state === 'queued';
    await follow(desk, 'browser_sessions', id, {
      from: [session.state],
      to: isQueued ? 'stopped' : 'closing',
      set,
      event: isQueued ? 'session.stopped' : 'session.closing',
    });
  }
  return stopped;
}

export async function pauseAccount(ctx: WriteContext, id: string) {
  const account = await findAccount(ctx, id, true);
  mustBeKept(account);
  if (account.paused_at !== null) {
    ctx.unchanged();
    return { tasks_held: 0, sessions_stopped: 0 };
  }
  await update(ctx, account.id, {
    paused_at: ctx.now,
    paused_by: ctx.who.membership_id,
    paused_via_login_id: ctx.who.login_id,
  });
  recorded(ctx, account);
  const tasks_held = await holdTasks(ctx, account.id, 'paused');
  const sessions_stopped = await stopSessions(ctx, account.id);
  await ctx.enqueue(runwayJob(ctx.orgId));
  ctx.audit({ details: { tasks_held, sessions_stopped } });
  return { tasks_held, sessions_stopped };
}

/** What a resume ends: the pause, the stop after a removal or a warning, and the mark of a post over the pace. */
async function heldBack(ctx: ReadContext, account: AccountRow) {
  const stopped = (await pacesOf(ctx, [account])).get(account.id)?.stopped ?? null;
  const tasks = (await heldTasks(ctx, account.id)).length;
  const isHeld = account.paused_at !== null || stopped !== null || account.over_pace_at !== null || tasks > 0;
  return { stopped, tasks, isHeld };
}

export async function wouldResume(ctx: ReadContext, id: string): Promise<{ what: string }> {
  const account = await findAccount(ctx, id);
  mustBeKept(account);
  const { stopped, tasks, isHeld } = await heldBack(ctx, account);
  if (!isHeld) return { what: `Nothing holds ${account.handle} back, so nothing changes.` };
  const { count } = await ctx.trx
    .selectFrom('standing_approvals')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', account.id)
    .where('state', '=', 'paused')
    .executeTakeFirstOrThrow();
  const paused = Number(count);
  return {
    what: [
      `Work goes on from ${account.handle}, inside its pace: ${some(tasks, 'task is', 'tasks are')} planned again, and what was approved leaves if its time has not passed.`,
      ...(stopped === null
        ? []
        : [
            stopped.why === 'removal'
              ? 'You say that it goes on after its post was removed.'
              : 'You say that it goes on after its warning.',
          ]),
      ...(account.standing === 'restricted'
        ? ['The network still restricts it, so nothing that promotes goes out.']
        : []),
      ...(paused === 0
        ? []
        : [
            `${some(paused, 'standing approval stays', 'standing approvals stay')} paused until resumed by itself.`,
          ]),
    ].join(' '),
  };
}

export async function resumeAccount(ctx: WriteContext, id: string): Promise<{ tasks_released: number }> {
  const account = await findAccount(ctx, id, true);
  mustBeKept(account);
  const { stopped, isHeld } = await heldBack(ctx, account);
  if (!isHeld) {
    ctx.unchanged();
    return { tasks_released: 0 };
  }
  await update(ctx, account.id, {
    paused_at: null,
    paused_by: null,
    paused_via_login_id: null,
    over_pace_at: null,
    ...(stopped === null
      ? {}
      : { recent_activity: json({ ...activityOf(account), cleared_at: ctx.now.toISOString() }) }),
  });
  recorded(ctx, account);
  const tasks_released = await releaseTasks(ctx, account.id);
  await endLooks(ctx, account.id, 'done', 'A person let the account go on');
  await ctx.enqueue(runwayJob(ctx.orgId));
  ctx.audit({
    details: { was_paused: account.paused_at !== null, after: stopped?.why ?? null, tasks_released },
  });
  return { tasks_released };
}

/* --------------------------------------------------------------------------------- where codes come from */

/** What the broker needs before it can take a code from there. Chapter 04 section 7.3, D62. */
async function codeSource(ctx: ReadContext, { account_id, code_source }: CodeInput, lock: boolean) {
  const account = await findAccount(ctx, account_id, lock);
  mustBeKept(account);
  const network = await ctx.trx
    .selectFrom('venues')
    .select(['name', 'browser_rule'])
    .where('id', '=', account.venue_id)
    .executeTakeFirstOrThrow();
  if (code_source === 'authenticator' || code_source === 'both') {
    const seed = await ctx.trx
      .selectFrom('vault_entries')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('account_id', '=', account.id)
      .where('kind', '=', 'totp_seed')
      .limit(1)
      .executeTakeFirst();
    if (seed === undefined)
      throw refuse.invalid(
        'code_source',
        `Put the authenticator secret of ${account.handle} in the vault first.`,
      );
  }
  let sender: string | null = null;
  if (code_source === 'mailbox_rule' || code_source === 'both') {
    const rule = browserRuleShape.safeParse(network.browser_rule);
    sender = rule.success ? rule.data.code_sender : null;
    if (sender === null)
      throw refuse.invalid(
        'code_source',
        `The rulebook does not name the address that ${network.name} sends its codes from, so no rule can find them.`,
      );
    const mailbox = await ctx.trx
      .selectFrom('connections')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('provider', '=', 'gmail')
      .where('state', 'in', ['healthy', 'degraded'])
      .limit(1)
      .executeTakeFirst();
    if (mailbox === undefined)
      throw refuse.invalid('code_source', 'Connect the mailbox that the codes arrive in first.');
  }
  return { account, network, sender };
}

export async function wouldSetCodeSource(ctx: ReadContext, input: CodeInput): Promise<{ what: string }> {
  const { account, network, sender } = await codeSource(ctx, input, false);
  const { signin_from_vault } = await ctx.trx
    .selectFrom('org_settings')
    .select('signin_from_vault')
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const from = [
    ...(input.code_source === 'authenticator' || input.code_source === 'both'
      ? ['computes the code from the authenticator secret in the vault']
      : []),
    ...(sender === null
      ? []
      : [
          `reads the newest message from ${sender} in the connected mailbox by a fixed rule, with no model, and takes the code out of it`,
        ]),
  ];
  const what =
    from.length === 0
      ? `When ${network.name} asks ${account.handle} for a code, the session waits for a person. With nobody there it closes after 60 minutes and is tried again later.`
      : `When ${network.name} asks ${account.handle} for a code and nobody is there, the browser ${from.join(', or ')}, and types it. No agent sees the code. A code by SMS, a CAPTCHA, a device approval and a passkey still wait for a person.`;
  return {
    what:
      from.length === 0 || signin_from_vault
        ? what
        : `${what} Sign-in by the platform is switched off for this organization, so nothing is typed until it is on.`,
  };
}

export async function setCodeSource(ctx: WriteContext, input: CodeInput): Promise<void> {
  const { account } = await codeSource(ctx, input, true);
  if (account.code_source === input.code_source) {
    ctx.unchanged();
    return;
  }
  await update(ctx, account.id, {
    code_source: input.code_source,
    code_source_set_by: ctx.who.membership_id,
    code_source_set_at: ctx.now,
  });
  recorded(ctx, account);
  ctx.audit({ details: { from: account.code_source, to: input.code_source } });
  await ctx.enqueue(runwayJob(ctx.orgId));
}
