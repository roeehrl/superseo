/** "Pause all agents" and "Pause all outbound work". Chapter 21 section 25.1, chapter 28 section 9. */
import { resumeHeld, stopRuns } from '@superseo/agents/runs';
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import contracts from '@superseo/api-contract/ops/main/org';
import type { MachinePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { wakeForWordsOf } from '../../../domain/conversations/index.ts';
import {
  type OwnPause,
  platformStops,
  readPauses,
  showPauses,
} from '../../../domain/org_data/organization.ts';

const activeStates = runMachine.states.filter((state) => !('end' in state)).map(({ key }) => key);

async function count(query: { executeTakeFirstOrThrow(): Promise<{ n: string | number | bigint }> }) {
  return Number((await query.executeTakeFirstOrThrow()).n);
}

const activeRuns = (ctx: ReadContext): Promise<number> =>
  count(
    ctx.trx
      .selectFrom('runs')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('org_id', '=', ctx.orgId)
      .where('state', 'in', activeStates),
  );

/** Approved, by a person or under a standing approval, and not all of it out yet. */
const itemsWaiting = (ctx: ReadContext): Promise<number> =>
  count(
    ctx.trx
      .selectFrom('approvals')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('org_id', '=', ctx.orgId)
      .where('state', '=', 'approved'),
  );

const some = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const already = (isSo: boolean): string => (isSo ? ' It is so already.' : '');

/** What of the platform's own goes on after the organization lifted its pause. */
async function stillStopped(ctx: ReadContext, paused: OwnPause): Promise<string> {
  const stops = (await platformStops(ctx)).filter(
    (stop) =>
      stop.mailbox_id === null &&
      (stop.stops === paused || stop.stops === 'everything' || stop.stops === 'changes'),
  );
  return stops.map(({ what }) => ` ${what}`).join('');
}

/** Turns one pause, with its event. Answers whether it was the other way before. */
async function turn(
  ctx: WriteContext,
  paused: OwnPause,
  isOn: boolean,
  reason: string | undefined,
): Promise<boolean> {
  const before = await readPauses(ctx, true);
  ctx.record({ kind: 'org_settings', id: ctx.orgId, name: 'Settings' });
  if (reason !== undefined) ctx.audit({ reason });
  const was = before[`${paused}_paused`];
  ctx.audit({ details: { paused, before: was, after: isOn } });
  if (was === isOn) {
    ctx.unchanged();
    return false;
  }
  await ctx.trx
    .updateTable('org_settings')
    .set({
      [`${paused}_paused`]: isOn,
      [`${paused}_paused_at`]: ctx.now,
      [`${paused}_paused_by`]: ctx.who.membership_id,
      [`${paused}_paused_via_login_id`]: ctx.who.login_id,
    })
    .where('org_id', '=', ctx.orgId)
    .execute();
  await ctx.emit({
    name: isOn ? 'pause.started' : 'pause.ended',
    record: { kind: 'org_settings', id: ctx.orgId },
    params: { paused },
  });
  return true;
}

const pauseOf = async (ctx: ReadContext, paused: OwnPause) =>
  (await showPauses(ctx, await readPauses(ctx)))[paused];

/** The runs are ended through the context, so that their changes are those of this operation. */
const machinesOf = (ctx: WriteContext): MachinePort<Trx> => ({
  transition: (_call, change) => ctx.transition(change),
  created: (_call, made) => ctx.created(made),
});

export const pauseRoutes = mainPart(contracts, {
  'org.agents_pause': {
    async would(ctx) {
      const { agents_paused } = await readPauses(ctx);
      const runs = await activeRuns(ctx);
      return {
        what: `${some(runs, 'run', 'runs')} would stop. A step that is running finishes, and nothing new starts until the agents are resumed.${already(agents_paused)}`,
      };
    },
    async run(ctx, { reason }) {
      // The pause comes first: a run that would start now waits for the row, and then finds it on.
      await turn(ctx, 'agents', true, reason);
      const { runIds } = await stopRuns(
        ctx.port,
        { machines: machinesOf(ctx) },
        { orgId: ctx.orgId, reason: 'The agents of the organization were paused' },
      );
      ctx.audit({ details: { runs_stopped: runIds.length } });
      return { agents: await pauseOf(ctx, 'agents'), runs_stopped: runIds.length };
    },
  },

  'org.agents_resume': {
    async would(ctx) {
      const { agents_paused } = await readPauses(ctx);
      return {
        what: `Runs may start again. A run that the pause stopped stays stopped: each agent takes up what happened since in its next turn.${already(!agents_paused)}${await stillStopped(ctx, 'agents')}`,
      };
    },
    async run(ctx, { reason }) {
      const lifted = await turn(ctx, 'agents', false, reason);
      const runs_resumed = lifted ? await resumeHeld(ctx.port, { orgId: ctx.orgId }) : 0;
      if (lifted) await wakeForWordsOf(ctx, null);
      return { agents: await pauseOf(ctx, 'agents'), runs_resumed };
    },
  },

  'org.outbound_pause': {
    async would(ctx) {
      const { outbound_paused } = await readPauses(ctx);
      const items = await itemsWaiting(ctx);
      return {
        what: `Every email, post and browser write would stop, releases under a standing approval too. ${some(items, 'approved item', 'approved items')} would wait. Nothing is dropped.${already(outbound_paused)}`,
      };
    },
    async run(ctx, { reason }) {
      await turn(ctx, 'outbound', true, reason);
      return { outbound: await pauseOf(ctx, 'outbound'), items_waiting: await itemsWaiting(ctx) };
    },
  },

  'org.outbound_resume': {
    async would(ctx) {
      const { outbound_paused } = await readPauses(ctx);
      const items = await itemsWaiting(ctx);
      return {
        what: `${some(items, 'approved item', 'approved items')} that waited could go out again. Each is checked again as it leaves.${already(!outbound_paused)}${await stillStopped(ctx, 'outbound')}`,
      };
    },
    async run(ctx, { reason }) {
      await turn(ctx, 'outbound', false, reason);
      return { outbound: await pauseOf(ctx, 'outbound'), items_waiting: await itemsWaiting(ctx) };
    },
  },
});
