/** What the Orchestrator tells a supervisor, and what a supervisor asks it. Chapter 22 sections 2 and 3. */
import { mainRoleReaches } from '@superseo/api-contract/manifest/access';
import { refuse } from '@superseo/api-contract/ops';
import type { InputOf } from '@superseo/api-contract/ops/contract';
import contracts from '@superseo/api-contract/ops/main/agent';
import { type JsonObject, json } from '@superseo/db';
import { sql } from 'kysely';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  type FoundAgent,
  labelOf,
  productAgent,
  queueTurn,
  readStandingOf,
} from '../../../domain/conversations/index.ts';

type SetInput = InputOf<(typeof contracts.operations)['agent.directive_set']>;

/** The most that a share changes at once, in points. Chapter 22 section 2: no thrashing. */
const mostPoints = 20;
/** A question that others joined stays short enough to be read in one turn. */
const longestQuestion = 8000;

const kindWords = { budget_share: 'Budget share', focus: 'Focus', hold: 'Hold', ask: 'Question' } as const;

interface Standing {
  readonly id: string;
  readonly product_id: string;
  readonly kind: string;
  readonly payload: JsonObject;
  readonly expires_at: Date | null;
}

/** The directives of an organization are changed one after the other: a share is weighed against all the others. */
const inTurn = (ctx: WriteContext) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`${ctx.orgId}/agent directives`}, 0))`.execute(ctx.trx);

/** The supervisor of a product that work is still done for. */
async function liveSupervisor(ctx: WriteContext, productId: string): Promise<FoundAgent> {
  const supervisor = await productAgent(ctx, productId);
  if (supervisor.product_state === 'archived') {
    throw refuse.state('archived', 'No agent works for this product.', 'product.restore');
  }
  return supervisor;
}

const standingOf = async (ctx: WriteContext, productId: string): Promise<Standing[]> =>
  (await ctx.trx
    .selectFrom('agent_directives')
    .select(['id', 'product_id', 'kind', 'payload', 'expires_at'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('replaced_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute()) as Standing[];

const inForce = (ctx: WriteContext, { expires_at }: Standing): boolean =>
  expires_at === null || expires_at > ctx.now;

async function end(ctx: WriteContext, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await ctx.trx
    .updateTable('agent_directives')
    .set({ replaced_at: ctx.now })
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...ids])
    .execute();
}

/**
 * An agent that answers in a chat of someone who may set a directive themselves does it because that person asked. A
 * turn that a person tried again is still a turn, and in a copy of a chat nobody asks anything.
 */
async function wasAsked(ctx: WriteContext): Promise<boolean> {
  if (ctx.caller.kind !== 'platform_agent') return true;
  const { rows } = await sql<{ role: 'owner' | 'admin' | 'member' | 'viewer' }>`
    select p.role from runs r join app.people_of_org() p on p.membership_id = r.started_by
    where r.org_id = ${ctx.orgId} and r.id = ${ctx.caller.runId} and r.trigger = 'person'
      and r.trigger_detail->>'kind' = 'chat' and r.source_run_id is null
      and p.state = 'active' and p.identity_state = 'active'`.execute(ctx.trx);
  return rows.some(({ role }) => mainRoleReaches(role, 'admin'));
}

/** The share before this one, after it was found that the new one may be set. */
async function weighShare(ctx: WriteContext, productId: string, share: number): Promise<number | null> {
  const { rows: before } = await sql<{ share: number | null; changed_today: boolean; tomorrow: Date }>`
    select (d.payload->>'share')::integer as share,
      (d.payload->'share') is distinct from (d.payload->'previous_share')
        and d.created_at >= date_trunc('day', ${ctx.now}::timestamptz at time zone o.time_zone)
          at time zone o.time_zone as changed_today,
      (date_trunc('day', ${ctx.now}::timestamptz at time zone o.time_zone) + interval '1 day')
        at time zone o.time_zone as tomorrow
    from agent_directives d join organizations o on o.id = d.org_id
    where d.org_id = ${ctx.orgId} and d.product_id = ${productId} and d.kind = 'budget_share'
    order by d.created_at desc, d.id desc`.execute(ctx.trx);
  // One that ran out or was lifted counts too: it is no way round the limits.
  const previous = before[0]?.share ?? null;
  if (previous !== null && previous !== share && !(await wasAsked(ctx))) {
    // A row that set the same share again, after the one before it had run out, changed nothing.
    const changed = before.find(({ changed_today }) => changed_today);
    if (changed !== undefined) {
      throw refuse.limit(
        'The share of this product was changed today. An agent changes a share at most once a day.',
        changed.tomorrow,
      );
    }
    if (Math.abs(share - previous) > mostPoints) {
      const [from, to] = [Math.max(1, previous - mostPoints), Math.min(100, previous + mostPoints)];
      throw refuse.invalid(
        'share',
        `The share is ${previous}%. An agent changes it by at most ${mostPoints} points: from ${from} to ${to}.`,
      );
    }
  }
  const { rows: others } = await sql<{ taken: string }>`
    select coalesce(sum((d.payload->>'share')::integer), 0) as taken
    from agent_directives d join products p on p.org_id = d.org_id and p.id = d.product_id
    where d.org_id = ${ctx.orgId} and d.kind = 'budget_share' and d.replaced_at is null
      and (d.expires_at is null or d.expires_at > ${ctx.now}) and d.product_id <> ${productId}
      and p.state <> 'archived'`.execute(ctx.trx);
  const left = Math.max(0, 100 - Number(others[0]?.taken ?? 0));
  if (share > left) {
    throw refuse.invalid(
      'share',
      `The other products hold ${100 - left}% of the budget, so at most ${left}% is left. Lower another share first.`,
    );
  }
  return previous;
}

/** What the kind takes, and nothing that belongs to another kind. */
function checkFields(input: SetInput, now: Date): void {
  const { kind, share, text, weight, expires_at, replaces, lift } = input;
  if (kind === 'budget_share' || kind === 'focus') {
    if (replaces !== undefined) {
      throw refuse.invalid('replaces', 'One stands at a time, and a new one replaces it. Leave this out.');
    }
  } else if (lift && replaces === undefined) {
    throw refuse.invalid('replaces', 'Name the hold or the question that no longer stands.');
  }
  if (lift) {
    for (const [field, value] of Object.entries({ share, text, weight, expires_at })) {
      if (value !== undefined) throw refuse.invalid(field, 'Lifting sets nothing new. Leave this out.');
    }
    return;
  }
  if (kind === 'budget_share' && share === undefined) {
    throw refuse.invalid(
      'share',
      'Give the share in percent, from 1 to 100. To stop a product, pause the product.',
    );
  }
  if (kind !== 'budget_share' && share !== undefined) {
    throw refuse.invalid('share', 'Only a budget share has a share. Leave it out.');
  }
  if (kind !== 'budget_share' && text === undefined) {
    throw refuse.invalid('text', 'Say in words what the supervisor has to do or to answer.');
  }
  if (kind !== 'focus' && weight !== undefined) {
    throw refuse.invalid('weight', 'Only a focus has a weight. Leave it out.');
  }
  if (expires_at !== undefined && new Date(expires_at) <= now) {
    throw refuse.invalid(
      'expires_at',
      'Give a time to come, or leave it out: it stands until it is replaced.',
    );
  }
}

const own = async (ctx: WriteContext, productId: string, id: string) => {
  const directive = (await readStandingOf(ctx, productId)).directives.find((row) => row.id === id);
  if (directive === undefined) throw new Error('A directive that was set does not stand');
  return directive;
};

const samePayload = (one: JsonObject, other: JsonObject): boolean =>
  ['share', 'text', 'weight'].every((name) => (one[name] ?? null) === (other[name] ?? null));

export default mainPart(contracts, {
  'agent.directive_set': {
    async run(ctx, input) {
      const { product_id: productId, kind, share, text, weight, replaces, lift, answers, reason } = input;
      checkFields(input, ctx.now);
      if (lift && kind === 'budget_share' && ctx.caller.kind === 'platform_agent') {
        throw refuse.never({
          text: 'A share stands until you set another one. Only a person takes it back.',
        });
      }
      const supervisor = await liveSupervisor(ctx, productId);
      await inTurn(ctx);
      const standing = await standingOf(ctx, productId);
      const isSingle = kind === 'budget_share' || kind === 'focus';
      const taken = standing.filter((row) => row.kind === kind && (isSingle || row.id === replaces));
      if (replaces !== undefined && taken.length === 0) {
        throw refuse.notFound(`${kind === 'hold' ? 'hold' : 'question'} that stands for this product`);
      }
      const decided = standing.filter((row) => row.kind === 'escalation' && row.id === answers);
      if (answers !== undefined && decided.length === 0) {
        throw refuse.notFound('open question of this supervisor');
      }
      const name = `${kindWords[kind]} of ${supervisor.product_name ?? 'the product'}`;
      const about = (id: string) => {
        ctx.record({ kind: 'agent_directive', id, name, product_id: productId });
        ctx.audit({
          ...(reason === undefined ? {} : { reason }),
          details: { kind, lifted: lift, ...(share === undefined ? {} : { share }) },
        });
      };

      if (lift) {
        const [first] = taken;
        if (first === undefined) {
          throw refuse.state('not set', `This product has no ${kindWords[kind].toLowerCase()} to lift.`);
        }
        const ended_ids = [...taken, ...decided].map(({ id }) => id);
        await end(ctx, ended_ids);
        about(first.id);
        return {
          directive: null,
          ended_ids,
          read_at: (await queueTurn(ctx, supervisor))?.toISOString() ?? null,
        };
      }

      const payload: JsonObject = {
        ...(share === undefined ? {} : { share }),
        ...(text === undefined ? {} : { text }),
        ...(weight === undefined ? {} : { weight }),
      };
      const expires_at = input.expires_at === undefined ? null : new Date(input.expires_at);
      const same = standing.find(
        (row) =>
          row.kind === kind &&
          inForce(ctx, row) &&
          samePayload(row.payload, payload) &&
          (row.expires_at?.getTime() ?? null) === (expires_at?.getTime() ?? null),
      );
      if (same !== undefined && decided.length === 0 && (replaces === undefined || replaces === same.id)) {
        ctx.unchanged();
        return {
          directive: await own(ctx, productId, same.id),
          ended_ids: [],
          read_at: supervisor.next_turn_at?.toISOString() ?? null,
        };
      }
      const setter = {
        run_id: ctx.who.run_id,
        set_by: ctx.who.membership_id,
        set_via_login_id: ctx.who.login_id,
      };
      const reworded = taken.find(
        (row) => kind === 'budget_share' && inForce(ctx, row) && row.payload.share === share,
      );
      if (reworded !== undefined) {
        // The share itself stands. When it was changed, and from what, is what the supervisor tightens by.
        const { previous_share = null } = reworded.payload;
        const ended_ids = decided.map(({ id }) => id);
        await end(ctx, ended_ids);
        await ctx.trx
          .updateTable('agent_directives')
          .set({ payload: json({ ...payload, previous_share }), expires_at, ...setter })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', reworded.id)
          .execute();
        about(reworded.id);
        const read_at = (await queueTurn(ctx, supervisor))?.toISOString() ?? null;
        return { directive: await own(ctx, productId, reworded.id), ended_ids, read_at };
      }
      if (share !== undefined) payload.previous_share = await weighShare(ctx, productId, share);
      const ended_ids = [...taken, ...decided].map(({ id }) => id);
      await end(ctx, ended_ids);
      const { id } = await ctx.trx
        .insertInto('agent_directives')
        .values({
          id: ctx.ids.next(),
          org_id: ctx.orgId,
          product_id: productId,
          kind,
          payload: json(payload),
          expires_at,
          ...setter,
          created_at: ctx.now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      about(id);
      const read_at = await queueTurn(ctx, supervisor);
      return {
        directive: await own(ctx, productId, id),
        ended_ids,
        read_at: read_at?.toISOString() ?? null,
      };
    },
  },

  'agent.escalate': {
    async run(ctx, { product_id: productId, question, subject }) {
      const supervisor = await liveSupervisor(ctx, productId);
      const orchestrator = await productAgent(ctx, null);
      await inTurn(ctx);
      const open = (await standingOf(ctx, productId)).filter(
        (row) => row.kind === 'escalation' && inForce(ctx, row),
      );
      const whole = (row: Standing) => String(row.payload.question ?? '');
      // Each question that joined is kept by itself: one can have a blank line in it.
      const asked = (row: Standing): readonly string[] =>
        Array.isArray(row.payload.asked) ? row.payload.asked.map(String) : [whole(row)];
      const same = open.find((row) =>
        subject === undefined ? whole(row) === question : row.payload.subject === subject,
      );
      const shown = async (id: string) => {
        const escalation = (await readStandingOf(ctx, productId)).escalations.find((row) => row.id === id);
        if (escalation === undefined) throw new Error('A question that was asked is not open');
        return escalation;
      };
      if (same !== undefined && (asked(same).includes(question) || whole(same) === question)) {
        ctx.unchanged();
        return {
          escalation: await shown(same.id),
          joined: true,
          read_at: orchestrator.next_turn_at?.toISOString() ?? null,
        };
      }
      let id = same?.id;
      if (same === undefined) {
        ({ id } = await ctx.trx
          .insertInto('agent_directives')
          .values({
            id: ctx.ids.next(),
            org_id: ctx.orgId,
            product_id: productId,
            kind: 'escalation',
            payload: json({ question, ...(subject === undefined ? {} : { subject }) }),
            run_id: ctx.who.run_id,
            set_by: ctx.who.membership_id,
            set_via_login_id: ctx.who.login_id,
            created_at: ctx.now,
          })
          .returning('id')
          .executeTakeFirstOrThrow());
      } else {
        const joined = [...asked(same), question];
        const text = joined.join('\n\n');
        if (text.length > longestQuestion) {
          throw refuse.limit(
            'This subject holds as many questions as one decision can. Wait for the answer.',
          );
        }
        await ctx.trx
          .updateTable('agent_directives')
          .set({ payload: json({ ...same.payload, question: text, asked: joined }) })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', same.id)
          .execute();
      }
      if (id === undefined) throw new Error('A question was asked and has no row');
      ctx.record({
        kind: 'agent_directive',
        id,
        name: `Question of the ${labelOf(supervisor)}`,
        product_id: productId,
      });
      ctx.audit({ details: { joined: same !== undefined } });
      const read_at = await queueTurn(ctx, orchestrator);
      return {
        escalation: await shown(id),
        joined: same !== undefined,
        read_at: read_at?.toISOString() ?? null,
      };
    },
  },
});
