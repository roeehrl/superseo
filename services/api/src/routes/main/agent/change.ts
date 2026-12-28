/** The organization's own subagent types (22 section 15), and the pause of one agent and its end (22 section 1.6). */
import { checkOwnType, pausedBy } from '@superseo/agents';
import type { AgentKey } from '@superseo/agents/define';
import { queueRun } from '@superseo/agents/runs';
import { refuse } from '@superseo/api-contract/ops';
import type { OutputOf } from '@superseo/api-contract/ops/contract';
import contracts from '@superseo/api-contract/ops/main/agent';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  describeOwnTypes,
  type FoundAgent,
  findAgent,
  isOpen,
  labelOf,
  openDraftOf,
  readOwnRow,
  wakeForUnread,
  wakeForWords,
} from '../../../domain/conversations/index.ts';
import {
  areSame,
  insertDraft,
  mayChangeInPlace,
  openLayer,
  refuseConflicts,
  rewriteDraft,
  type StoredItem,
  versionsOf,
} from '../../../domain/instructions/index.ts';
import { readRuns } from '../../../domain/runs/index.ts';

type OwnType = OutputOf<(typeof contracts.operations)['agent.type_save']>;

/** Holds the row until the transaction ends, so that two calls do not each write a next version. */
const holdAgent = (ctx: WriteContext, id: string) =>
  sql`select 1 from agents where org_id = ${ctx.orgId} and id = ${id} for update`.execute(ctx.trx);

/**
 * The open runs that the pause of this agent holds: its own, and those of its subagents that `pausedBy` holds for it.
 * The engine asks the same function before each step, so nothing is named here that goes on.
 */
async function heldRuns(ctx: ReadContext, agent: FoundAgent) {
  const { orgId } = ctx;
  const theirs =
    agent.kind === 'custom'
      ? sql`r.agent_id = ${agent.id}`
      : sql`r.product_id is not distinct from ${agent.product_id}::uuid`;
  const open = await readRuns(ctx, sql`${isOpen} and ${theirs}`, sql`order by r.created_at, r.id`);
  const held: typeof open = [];
  for (const run of open) {
    const isOwn = agent.kind === 'custom' || run.agent_type === agent.kind;
    const of = { orgId, productId: run.product_id, agentId: run.agent_id };
    if (isOwn || (await pausedBy(ctx.trx, of, ctx.hard.agents))?.by === 'agent') held.push(run);
  }
  return held;
}

async function needFreeName(ctx: WriteContext, name: string, ownId: string | null): Promise<void> {
  // Two saves of one name at once wait for each other here, and the second is refused.
  await sql`select pg_advisory_xact_lock(hashtextextended(${`${ctx.orgId}/own agent types`}, 0))`.execute(
    ctx.trx,
  );
  const { rows } = await sql<{ id: string }>`
    select id from agents where org_id = ${ctx.orgId} and kind = 'custom' and removed_at is null
      and lower(name) = lower(${name})`.execute(ctx.trx);
  if (rows.some(({ id }) => id !== ownId)) {
    throw refuse.invalid(
      'name',
      `There is another subagent type with the name ${name}. Choose another name.`,
    );
  }
}

/** The rules as they are written, with the id of each that was there before: what was measured of it stays with it. */
function itemsFor(ctx: WriteContext, rules: readonly string[], before: readonly StoredItem[]): StoredItem[] {
  const source = { kind: ctx.who.login_id === null ? 'person' : 'coding_agent' };
  const old = [...before];
  return rules.map((text): StoredItem => {
    const at = old.findIndex((item) => item.text === text);
    const [same] = at < 0 ? [] : old.splice(at, 1);
    return same ?? { id: ctx.ids.next(), version: 1, text, source };
  });
}

/**
 * Keeps the rules of the role layer (22 section 1.3, 16 section 8). A rule that breaks a locked layer is refused. The
 * first rules are the type itself and are in force with it. Later ones are a draft, as `instruction.save` makes it: it
 * is tested with `instruction.test`, and an admin makes it current with `instruction.activate`.
 */
async function writeRoleLayer(
  ctx: WriteContext,
  agentId: string,
  rules: readonly string[],
): Promise<'written' | 'same'> {
  const key = {
    layer: 'role',
    agent_id: agentId,
    agent_type: null,
    product_id: null,
    campaign_id: null,
  } as const;
  const layer = await openLayer(ctx, key);
  const versions = await versionsOf(ctx, layer);
  const current = versions.find(({ id }) => id === layer.current_version_id) ?? null;
  const draft = openDraftOf(versions, current?.version ?? 0);
  const items = itemsFor(ctx, rules, [...(current?.items ?? []), ...(draft?.items ?? [])]);
  // Written as they are in force, the rules were not touched, and a draft stays what it is.
  if ([current, draft].some((known) => known !== null && areSame(items, known.items))) return 'same';
  await refuseConflicts(ctx, items, current?.items ?? []);
  const made = { items, from: current, note: '' };
  if (draft !== null && mayChangeInPlace(ctx, draft)) {
    await rewriteDraft(ctx, draft, made);
    return 'written';
  }
  const { id } = await insertDraft(ctx, layer, versions, made);
  if (current !== null) return 'written';
  await ctx.transition({ table: 'instruction_versions', id, to: 'current', as: 'instruction.activate' });
  await ctx.trx
    .updateTable('instructions')
    .set({ current_version_id: id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', layer.id)
    .execute();
  return 'written';
}

const sameJson = async (ctx: WriteContext, one: unknown, other: unknown): Promise<boolean> => {
  const { rows } = await sql<{ same: boolean }>`
    select ${JSON.stringify(one)}::jsonb = ${JSON.stringify(other)}::jsonb as same`.execute(ctx.trx);
  return rows[0]?.same === true;
};

async function described(ctx: ReadContext, agentId: string): Promise<OwnType> {
  const [type] = await describeOwnTypes(ctx, agentId);
  if (type === undefined) throw refuse.notFound('subagent type');
  return type;
}

const needInUse = (agent: FoundAgent): void => {
  if (agent.removed_at !== null)
    throw refuse.state('removed', 'It starts no run any more.', 'agent.type_save');
};

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export default mainPart(contracts, {
  'agent.type_save': {
    async run(ctx, input) {
      const { agent_id: givenId, instructions, ...given } = input;
      checkOwnType(given);
      if (givenId !== undefined) {
        needInUse(await readOwnRow(ctx, givenId));
        await holdAgent(ctx, givenId);
      }
      await needFreeName(ctx, given.name, givenId ?? null);
      const values = {
        name: given.name,
        agent_type: given.permission_set,
        result_schema: json(given.result_schema as JsonObject),
        mcp_server_url: given.mcp_server_url,
      };
      let id = givenId;
      if (id === undefined) {
        ({ id } = await ctx.trx
          .insertInto('agents')
          .values({
            id: ctx.ids.next(),
            org_id: ctx.orgId,
            kind: 'custom',
            ...values,
            created_by: ctx.who.membership_id,
            created_via_login_id: ctx.who.login_id,
          })
          .returning('id')
          .executeTakeFirstOrThrow());
      } else {
        const before = await described(ctx, id);
        const rowChanged =
          before.name !== given.name ||
          before.permission_set !== given.permission_set ||
          before.own?.mcp_server_url !== given.mcp_server_url ||
          !(await sameJson(ctx, before.own?.result_schema, given.result_schema));
        const rules = await writeRoleLayer(ctx, id, instructions);
        if (rules === 'same' && !rowChanged) {
          ctx.unchanged();
          return before;
        }
        await ctx.trx
          .updateTable('agents')
          .set(values)
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', id)
          .execute();
      }
      if (givenId === undefined) await writeRoleLayer(ctx, id, instructions);
      ctx.record({ kind: 'agent', id, name: given.name });
      ctx.audit({ details: { permission_set: given.permission_set, rules: instructions.length } });
      return described(ctx, id);
    },
  },

  'agent.type_remove': {
    async would(ctx, { agent_id: agentId }) {
      const agent = await readOwnRow(ctx, agentId);
      needInUse(agent);
      const open = (await heldRuns(ctx, agent)).length;
      const running =
        open === 0
          ? 'No run of it is open.'
          : `${counted(open, 'run', 'runs')} of it ${open === 1 ? 'goes' : 'go'} on to the end.`;
      return {
        what: `The subagent type ${labelOf(agent)} starts no run any more. ${running} Its past runs stay.`,
      };
    },
    async run(ctx, { agent_id: agentId }) {
      await holdAgent(ctx, agentId);
      const agent = await readOwnRow(ctx, agentId);
      needInUse(agent);
      await ctx.trx
        .updateTable('agents')
        .set({ removed_at: ctx.now })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', agentId)
        .execute();
      ctx.record({ kind: 'agent', id: agentId, name: labelOf(agent) });
      return { agent_id: agentId, name: labelOf(agent), removed_at: ctx.now.toISOString() };
    },
  },

  'agent.pause': {
    async run(ctx, { agent_id: agentId, reason }) {
      await holdAgent(ctx, agentId);
      const agent = await findAgent(ctx, agentId);
      needInUse(agent);
      if (agent.paused) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('agents')
          .set({
            paused: true,
            paused_at: ctx.now,
            paused_by: ctx.who.membership_id,
            paused_via_login_id: ctx.who.login_id,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', agentId)
          .execute();
      }
      const held = await heldRuns(ctx, agent);
      if (!agent.paused) {
        ctx.record({ kind: 'agent', id: agentId, name: labelOf(agent), product_id: agent.product_id });
        ctx.audit({ ...(reason === undefined ? {} : { reason }), details: { held_runs: held.length } });
      }
      return {
        agent_id: agentId,
        name: labelOf(agent),
        paused: true as const,
        paused_at: (agent.paused_at ?? ctx.now).toISOString(),
        held_run_ids: held.map(({ id }) => id),
      };
    },
  },

  'agent.resume': {
    async run(ctx, { agent_id: agentId, reason }) {
      await holdAgent(ctx, agentId);
      const agent = await findAgent(ctx, agentId);
      needInUse(agent);
      const held = agent.paused ? await heldRuns(ctx, agent) : [];
      if (agent.paused) {
        await ctx.trx
          .updateTable('agents')
          .set({ paused: false, paused_at: null, paused_by: null, paused_via_login_id: null })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', agentId)
          .execute();
      }
      const wider = await pausedBy(
        ctx.trx,
        { orgId: ctx.orgId, productId: agent.product_id, agentId },
        ctx.hard.agents,
      );
      const answer = {
        agent_id: agentId,
        name: labelOf(agent),
        paused: false as const,
        still_paused_by: wider === null || wider.by === 'agent' ? null : wider.by,
      };
      if (!agent.paused) {
        ctx.unchanged();
        return { ...answer, resumed_run_ids: [] };
      }
      // Under a wider pause they stay held, and whoever lifts that one lets them go on.
      const resumed = wider === null ? held : [];
      for (const { id, agent_type, product_id: productId } of resumed) {
        const agentType = agent_type as AgentKey;
        await queueRun(ctx.port, { id, orgId: ctx.orgId, agentType, productId });
      }
      if (wider === null) {
        await wakeForUnread(ctx, agent);
        await wakeForWords(ctx, agent);
      }
      ctx.record({ kind: 'agent', id: agentId, name: labelOf(agent), product_id: agent.product_id });
      ctx.audit({
        ...(reason === undefined ? {} : { reason }),
        details: { resumed_runs: resumed.length },
      });
      return { ...answer, resumed_run_ids: resumed.map(({ id }) => id) };
    },
  },
});
