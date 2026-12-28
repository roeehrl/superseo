/**
 * The stops the platform sets on one customer: a mailbox, or the organization. Chapter 23 section 18 and
 * chapter 24 section 12. Each is a row of `feature_switches`, which the sender, the gate of the worker and the
 * pipeline read at the last step. A mailbox keeps its own state under it (21 section 13).
 */
import type { MailboxState } from '@superseo/api-contract/manifest/machines/mailbox';
import { type FeatureSwitchKey, featureSwitch, featureSwitches, refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { readSwitches } from '../../pipeline/switches.ts';
import { readSwitchStates, type SwitchState, setSwitch } from '../switches.ts';
import { mailboxLabels, readMailboxes, readStops, readWaiting } from './health.ts';

async function organizationName(ctx: ReadContext): Promise<string> {
  const { name } = await ctx.trx
    .selectFrom('organizations')
    .select('name')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return name;
}

const some = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

async function mailboxOf(ctx: ReadContext, id: string) {
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('mailbox');
  const label = (await mailboxLabels(ctx, [ctx.orgId])).get(id) ?? 'A mailbox';
  return { id: row.id, label, state: row.state as MailboxState };
}

/** What waits in the mailboxes of the organization, or in one of them, once nothing may leave. */
async function wouldWait(ctx: ReadContext, mailboxId?: string) {
  const waiting = await readWaiting(ctx, [ctx.orgId]);
  let sequences = 0;
  let messages = 0;
  for (const [id, one] of waiting) {
    if (mailboxId !== undefined && id !== mailboxId) continue;
    sequences += one.sequences;
    messages += one.messages;
  }
  if (messages === 0) return 'No released email waits.';
  return `${some(messages, 'released email')} of ${some(sequences, 'sequence')} would wait, and none is lost.`;
}

type Work = 'outbound' | 'agents' | 'browser';
const workNames: Readonly<Record<Work, string>> = {
  outbound: 'sending',
  agents: 'agents',
  browser: 'browser work',
};

/**
 * What goes on holding a kind of work of the organization once the stop `lifted` is gone: the configuration, the
 * switches of chapter 25 section 12, and the pause that the customer set. One sentence each. The switch `read_only`
 * is not among them: while it is on, nobody can lift a stop at all.
 */
async function stillHolds(ctx: ReadContext, lifted: FeatureSwitchKey, work: Work): Promise<string[]> {
  const { on, agentsPaused } = await readSwitches(ctx.trx, ctx.orgId);
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select('outbound_paused')
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirst();
  const found: string[] = [];
  if (work === 'outbound' && !ctx.hard.outbound) found.push('OUTBOUND is off in the configuration.');
  if (work === 'agents' && !ctx.hard.agents) found.push('AGENTS is off in the configuration.');
  for (const { key, name, stops, on_means } of featureSwitches) {
    if (key === lifted || on_means !== 'stopped' || !on.has(key)) continue;
    if (key === 'abuse.suspend') found.push('The organization is suspended.');
    else if (key === 'abuse.sending_suspend') {
      if (work === 'outbound') found.push("All of the organization's sending is stopped.");
    } else if (stops === work) found.push(`The switch "${name}" is on.`);
  }
  if (work === 'outbound' && settings?.outbound_paused === true) {
    found.push('The organization paused its outbound work itself.');
  }
  if (work === 'agents' && agentsPaused) found.push('The organization paused its agents itself.');
  return found;
}

/** What still holds one mailbox when the platform's stop on it is lifted. */
async function mailboxStillHeld(ctx: ReadContext, id: string): Promise<string[]> {
  const found = await stillHolds(ctx, 'abuse.mailbox_suspend', 'outbound');
  const mailbox = (await readMailboxes(ctx, [ctx.orgId])).find((one) => one.id === id);
  if (mailbox?.state === 'paused_itself') {
    found.push('It also paused itself, and that waits for its customer.');
  } else if (mailbox?.state !== 'ramping' && mailbox?.state !== 'sending') {
    found.push(`Its own state is ${(mailbox?.state ?? 'removed').replaceAll('_', ' ')}.`);
  }
  return found;
}

/**
 * Sets or lifts one of these stops. One that is so already keeps who set it, when and why: the screens show since
 * when a stop holds (23 section 18), and nothing changed.
 */
async function setStop(
  ctx: WriteContext,
  change: { key: FeatureSwitchKey; mailboxId?: string; isOn: boolean; reason: string },
): Promise<SwitchState> {
  const { key, mailboxId = null, isOn, reason } = change;
  // There may be no row yet, so the row itself cannot be locked.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`stop ${key} ${mailboxId ?? ctx.orgId}`}, 0))`.execute(
    ctx.trx,
  );
  const row = await ctx.trx
    .selectFrom('feature_switches')
    .select(['id', 'is_on'])
    .where('key', '=', key)
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', mailboxId === null ? 'is' : '=', mailboxId)
    .executeTakeFirst();
  if (row === undefined || row.is_on !== isOn) {
    return setSwitch(ctx, { key, orgId: ctx.orgId, mailboxId, isOn, reason });
  }
  ctx.record({ kind: 'feature_switch', id: row.id, name: featureSwitch(key).name });
  ctx.audit({ reason, details: { key, before: isOn, after: isOn, mailbox_id: mailboxId } });
  ctx.unchanged();
  const states = await readSwitchStates(ctx, [key], ctx.orgId);
  const state = states.find((one) => one.org_id === ctx.orgId && one.mailbox_id === mailboxId);
  if (state === undefined) throw new Error('The stop is not there');
  return state;
}

export async function sayMailboxStop(ctx: ReadContext, id: string, isOn: boolean): Promise<{ what: string }> {
  const { label, state } = await mailboxOf(ctx, id);
  if (isOn && state === 'removed') throw refuse.state('removed', 'It sends nothing any more.');
  const name = `"${label}" of ${await organizationName(ctx)}`;
  const stopped = (await readStops(ctx, [ctx.orgId])).mailbox(ctx.orgId, id) !== null;
  if (stopped === isOn) {
    return {
      what: `${name} ${isOn ? 'is stopped by the platform already' : 'is not stopped by the platform'}.`,
    };
  }
  if (!isOn) {
    const held = await mailboxStillHeld(ctx, id);
    return {
      what:
        held.length === 0
          ? `${name} would send again.`
          : `The platform's stop on ${name} would be lifted, and it would still send nothing. ${held.join(' ')}`,
    };
  }
  return {
    what: `${name} would send nothing until the platform lifts it. ${await wouldWait(ctx, id)} The rest of the organization's sending goes on.`,
  };
}

export async function stopMailbox(
  ctx: WriteContext,
  change: { mailbox_id: string; isOn: boolean; reason: string },
) {
  const mailbox = await mailboxOf(ctx, change.mailbox_id);
  if (change.isOn && mailbox.state === 'removed') {
    throw refuse.state('removed', 'It sends nothing any more.');
  }
  const state = await setStop(ctx, {
    key: 'abuse.mailbox_suspend',
    mailboxId: mailbox.id,
    isOn: change.isOn,
    reason: change.reason,
  });
  return { ...state, mailbox };
}

export async function saySendingStop(ctx: ReadContext, isOn: boolean): Promise<{ what: string }> {
  const name = await organizationName(ctx);
  const stops = await readStops(ctx, [ctx.orgId]);
  if ((stops.sending(ctx.orgId) !== null) === isOn) {
    return {
      what: isOn
        ? `All sending of ${name} is stopped by the platform already.`
        : `The sending of ${name} is not stopped by the platform.`,
    };
  }
  if (isOn) {
    return {
      what: `${name} would send nothing until the platform lifts it: no email, no post and no browser write. ${await wouldWait(ctx)} Reading, measuring and drafting go on.`,
    };
  }
  const held = await stillHolds(ctx, 'abuse.sending_suspend', 'outbound');
  if (held.length > 0) {
    return {
      what: `The platform's stop on all sending of ${name} would be lifted, and it would still send nothing. ${held.join(' ')} ${await wouldWait(ctx)}`,
    };
  }
  const waiting = await readWaiting(ctx, [ctx.orgId]);
  let leaves = 0;
  let stays = 0;
  for (const mailbox of await readMailboxes(ctx, [ctx.orgId])) {
    const one = waiting.get(mailbox.id);
    if (one === undefined) continue;
    const maySend =
      (mailbox.state === 'ramping' || mailbox.state === 'sending') &&
      stops.mailbox(ctx.orgId, mailbox.id) === null;
    const free = maySend ? one.messages - one.paused_messages : 0;
    leaves += free;
    stays += one.messages - free;
  }
  return {
    what: [
      `${name} would send again.`,
      leaves === 0
        ? 'No released email waits to leave.'
        : `${some(leaves, 'released email')} would leave, at the pace of ${leaves === 1 ? 'its mailbox' : 'their mailboxes'}.`,
      ...(stays === 0
        ? []
        : [
            `${stays} more ${stays === 1 ? 'waits' : 'wait'} because ${stays === 1 ? 'its' : 'their'} mailbox or sequence is paused.`,
          ]),
    ].join(' '),
  };
}

export const stopSending = (ctx: WriteContext, isOn: boolean, reason: string) =>
  setStop(ctx, { key: 'abuse.sending_suspend', isOn, reason });

export async function saySuspension(ctx: ReadContext, isOn: boolean): Promise<{ what: string }> {
  const name = await organizationName(ctx);
  const stops = await readStops(ctx, [ctx.orgId]);
  if ((stops.everything(ctx.orgId) !== null) === isOn) {
    return { what: isOn ? `${name} is suspended already.` : `${name} is not suspended.` };
  }
  if (!isOn) {
    const still: string[] = [];
    for (const work of ['agents', 'outbound', 'browser'] as const) {
      const held = await stillHolds(ctx, 'abuse.suspend', work);
      if (held.length > 0) still.push(`Its ${workNames[work]} would stay stopped. ${held.join(' ')}`);
    }
    return {
      what: [
        `${name} could sign in again, and its work would go on${still.length === 0 ? '' : ', but not all of it'}.`,
        ...still,
      ].join(' '),
    };
  }
  const { rows } = await sql<{ runs: number; logins: number }>`
    select (select count(*)::int from runs where org_id = ${ctx.orgId} and state = 'running') as runs,
      (select count(*)::int from mcp_logins where org_id = ${ctx.orgId} and server = 'main'
        and state = 'active' and expires_at > ${ctx.now}) as logins`.execute(ctx.trx);
  const { runs, logins } = rows[0] ?? { runs: 0, logins: 0 };
  return {
    what: `${name} would be suspended: its sign-in shows a notice and all its work stops. ${some(runs, 'run')} would stop after the step that is worked now and go on once the suspension is lifted, and ${some(logins, 'agent login')} would be refused. ${await wouldWait(ctx)} Nothing is deleted.`,
  };
}

export const suspend = (ctx: WriteContext, isOn: boolean, reason: string) =>
  setStop(ctx, { key: 'abuse.suspend', isOn, reason });
