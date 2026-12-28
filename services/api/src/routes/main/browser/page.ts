/** The page of a session: reading it, and writing on it with the release that its place asks for. */
import { type InputOf, type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/browser';
import { mayOpen, mayRead } from '@superseo/guardrails/browser';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart, person } from '../../../declare.ts';
import { doorOf } from '../../../domain/browser/door.ts';
import { holdForPerson } from '../../../domain/browser/hold.ts';
import { placeOfPage } from '../../../domain/browser/places.ts';
import { askBroker } from '../../../domain/browser/protocol.ts';
import { findSession, pageOf, type SessionRow } from '../../../domain/browser/records.ts';
import {
  isReleased,
  itemOf,
  mustRun,
  onceOf,
  type PreparedWrite,
  prepareWrite,
  recordSubmission,
  type Sent,
  sendApproved,
  textWasApproved,
  writeOnPage,
  writePayloadSchema,
} from '../../../domain/browser/writing.ts';
import { deskOf } from '../../../domain/release/desk.ts';
import { pauseOn } from '../../../domain/release/index.ts';
import { payloadHash } from '../../../domain/release/payload.ts';
import { openRow } from '../../../domain/release/rows.ts';

type Act = InputOf<(typeof contracts.operations)['browser.act']>;
type Acted = Wire<MainData<'browser.act'>>;

const nothing: Omit<Acted, 'state'> = {
  session_id: null,
  approval_id: null,
  leaves_at: null,
  url: null,
  step: null,
  handoff_id: null,
  placement_id: null,
};

const sentence = (reason: string): string => (reason.endsWith('.') ? reason : `${reason}.`);

const aboutSession = (ctx: WriteContext, session: SessionRow) =>
  ctx.record({
    kind: 'browser_session',
    id: session.id,
    name: session.goal.slice(0, 120),
    product_id: session.product_id,
  });

/** What a write would do, in one sentence. The values are the approved text, and are not said again. */
function saysWrite({ payload, place }: PreparedWrite): string {
  const count = payload.fields.length;
  const fills = count === 0 ? '' : `fills in ${count} ${count === 1 ? 'field' : 'fields'}`;
  const presses = payload.control === null ? '' : `presses "${payload.control}"`;
  return `It ${[fills, presses].filter((words) => words !== '').join(' and ')} on ${payload.address} at ${place.name}.`;
}

async function notPaused(ctx: WriteContext, { session, place }: PreparedWrite): Promise<void> {
  const reason = await pauseOn(ctx.trx, ctx.orgId, ctx.hard, {
    product_id: session.product_id,
    venue_id: place.id,
    account_id: session.account_id,
    mailbox_id: null,
    route: 'browser',
  });
  if (reason !== null) throw refuse.paused(reason);
}

/** Queues the sender at the time the item may leave. The sweep asks for the same job, under the same key. */
async function sendLater(
  ctx: WriteContext,
  item: { approval_id: string; account_id: string | null; leaves_at: Date },
): Promise<Acted> {
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id: item.approval_id },
    key: `send.approved:${item.approval_id}`,
    run_at: item.leaves_at,
    ...(item.account_id === null ? {} : { queue: `account:${item.account_id}` }),
  });
  return { ...nothing, state: 'waits', approval_id: item.approval_id, leaves_at: item.leaves_at };
}

const saysSent = (
  sent: Exclude<Sent, { state: 'stays' }>,
  session: SessionRow,
  approval_id: string,
): Acted => ({
  ...nothing,
  session_id: session.id,
  approval_id,
  ...sent,
});

/** The session was opened to carry out an approved item. It does exactly that, and nothing beside it. */
async function carryOut(
  ctx: WriteContext,
  prepared: PreparedWrite,
  carried: NonNullable<PreparedWrite['carries']>,
): Promise<Acted> {
  const { session, payload } = prepared;
  if (carried.state === 'used') {
    const placement = await ctx.trx
      .selectFrom('placements')
      .select(['id', 'url'])
      .where('org_id', '=', ctx.orgId)
      .where('approval_id', '=', carried.id)
      .executeTakeFirst();
    ctx.unchanged();
    return {
      ...nothing,
      state: 'done',
      session_id: session.id,
      approval_id: carried.id,
      url: placement?.url ?? null,
      placement_id: placement?.id ?? null,
    };
  }
  if (!carried.is_same) {
    const { handoff } = await holdForPerson(ctx, session, {
      reason: 'outside_payload',
      detail: `Asked for: ${saysWrite(prepared)} That is not what was approved.`,
      origin: new URL(payload.address).origin,
    });
    return {
      ...nothing,
      state: 'handoff',
      session_id: session.id,
      approval_id: carried.id,
      handoff_id: handoff.id,
    };
  }
  const sent = await sendApproved(ctx, session, {
    approval_id: carried.id,
    payload,
    once: carried.once,
    // A write that names every field is built again from the call, and never read from the row.
    ...(writePayloadSchema.safeParse(carried.approved).success ? {} : { approved: carried.approved }),
  });
  if (sent.state !== 'stays') return saysSent(sent, session, carried.id);
  const { leave } = sent;
  if (leave.outcome === 'later') {
    return sendLater(ctx, { approval_id: carried.id, account_id: session.account_id, leaves_at: leave.at });
  }
  if (leave.outcome === 'held') throw refuse.paused(sentence(leave.reason), { operation: 'approval.get' });
  throw refuse.state('not to be sent', sentence(leave.reason), 'approval.get');
}

/** The running session of the account that asked for the item, when it is still there. */
async function sessionThatAsked(
  ctx: WriteContext,
  approvalId: string,
  accountId: string | null,
): Promise<SessionRow | undefined> {
  if (accountId === null) return undefined;
  const { task_id } = await ctx.trx
    .selectFrom('approvals')
    .select('task_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', approvalId)
    .executeTakeFirstOrThrow();
  return ctx.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', accountId)
    .where('task_id', 'is not distinct from', task_id)
    .where('state', '=', 'running')
    .forUpdate()
    .executeTakeFirst();
}

const actsOn = async (ctx: ReadContext, input: Act) => {
  const { session, place } = await prepareWrite(ctx, input);
  return { product_id: session.product_id, venue_id: place.id, account_id: session.account_id };
};

export const page = mainPart(contracts, {
  'browser.read': {
    async run(ctx, input) {
      const session = await findSession(ctx, input.session_id);
      mustRun(session);
      if (input.url !== undefined && input.step !== undefined) {
        throw refuse.invalid('step', 'Give `url` or a step, and not both.');
      }
      const step =
        input.step ??
        (input.url === undefined ? { kind: 'look' as const } : { kind: 'open' as const, address: input.url });
      const rules = { hosts: session.allow_list, platform_hosts: doorOf(ctx).platform_hosts };
      // A step on the page that is open follows the rule of the place it belongs to, also in a session over two.
      const goesTo =
        'address' in step
          ? step.address
          : ((await pageOf(ctx, session)) ?? `https://${session.allow_list[0]?.replace(/^\*\./, '')}/`);
      const place = await placeOfPage(ctx, session, goesTo);
      const search_fields = place?.rule.search_fields ?? [];
      const named = (name: string) => ({ name, label: null, type: null, autocomplete: null });
      const allowed = mayRead(
        step.kind === 'type' || step.kind === 'press' ? { kind: step.kind, field: named(step.field) } : step,
        rules,
        { search_fields },
      );
      if (!allowed.ok) throw refuse.guardrail('browser_read', sentence(allowed.reason));
      const seen = await askBroker(ctx, session.id, 'read', {
        step,
        rules: {
          hosts: session.allow_list,
          platform_hosts: [...rules.platform_hosts],
          search_fields,
          reads_per_hour_most: place?.rule.reads_per_hour_most ?? null,
        },
      });
      // The broker stopped it already. What it still shows of a page outside the list is not passed on.
      const stands = mayOpen(seen.url, rules, 'redirect');
      if (!stands.ok) throw refuse.guardrail('allow_list', sentence(stands.reason));
      ctx.outside({
        from: new URL(seen.url).hostname,
        source: seen.url,
        read_at: ctx.now,
        text: `${seen.title}\n\n${seen.tree}`,
      });
      ctx.show({ session: session.id });
      const { url, element_count, is_cut, tabs, wall } = seen;
      return { session_id: session.id, url, step: seen.step, element_count, is_cut, tabs, wall };
    },
  },

  'browser.act': {
    async by_state(ctx, input) {
      const prepared = await prepareWrite(ctx, input);
      return isReleased(prepared) || !prepared.signed_in ? 'confirm' : 'person';
    },

    person: person({
      payload: writePayloadSchema,
      acts_on: actsOn,

      async request(ctx, input: Act) {
        const prepared = await prepareWrite(ctx, input);
        const { session, payload } = prepared;
        const open = await openRow(deskOf(ctx), payloadHash(payload));
        ctx.show({ session: session.id });
        const item = await itemOf(ctx, prepared, input.note ?? null);
        // The same write was asked for before: its session is closed, and the answer is the same request.
        if (session.state !== 'running' && open !== undefined) return item;
        mustRun(session);
        // No session is held open for the days of a yes. Keep it open when approved now, or when awaiting
        // an async second reading under an active standing approval with hold_minutes = 0.
        const keepOpen =
          (open?.kind === 'standing' && open.state === 'approved') ||
          (open?.state === 'pending' &&
            open.second_reader === 'not_run' &&
            open.held_under_id !== null &&
            (await ctx.trx
              .selectFrom('standing_approvals')
              .select('id')
              .where('org_id', '=', ctx.orgId)
              .where('id', '=', open.held_under_id)
              .where('state', '=', 'active')
              .where('hold_minutes', '=', 0)
              .where('ends_at', '>', ctx.now)
              .executeTakeFirst()) !== undefined) ||
          (open === undefined &&
            item.standing_kind !== null &&
            (await ctx.trx
              .selectFrom('standing_approvals')
              .select('id')
              .where('org_id', '=', ctx.orgId)
              .where('state', '=', 'active')
              .where('kind', '=', item.standing_kind)
              .where('product_id', '=', item.product_id)
              .where('venue_id', '=', item.venue_id ?? null)
              .where('account_id', '=', payload.account_id)
              .where('hold_minutes', '=', 0)
              .where('ends_at', '>', ctx.now)
              .executeTakeFirst()) !== undefined);
        if (!keepOpen) {
          await ctx.transition({
            table: 'browser_sessions',
            id: session.id,
            from: ['running'],
            to: 'closing',
            as: 'browser.session_close',
            set: { ends_as: 'finished', end_reason: 'waits_for_approval' },
          });
        }
        return item;
      },

      async run(ctx, item): Promise<Acted> {
        const { approval_id, payload, leaves_at } = item;
        const session =
          item.kind === 'standing' && leaves_at <= ctx.now
            ? await sessionThatAsked(ctx, approval_id, payload.account_id)
            : undefined;
        if (session !== undefined) {
          const sent = await sendApproved(ctx, session, { approval_id, payload });
          if (sent.state !== 'stays') {
            aboutSession(ctx, session);
            return saysSent(sent, session, approval_id);
          }
          if (sent.leave.outcome === 'never' || sent.leave.outcome === 'skip') {
            throw refuse.state('not to be sent', sentence(sent.leave.reason), 'approval.get');
          }
        }
        ctx.record({ kind: 'approval', id: approval_id, product_id: item.product_id });
        return sendLater(ctx, { approval_id, account_id: payload.account_id, leaves_at });
      },
    }),

    confirm: {
      acts_on: actsOn,

      async would(ctx, input) {
        const prepared = await prepareWrite(ctx, input);
        if (prepared.carries?.state !== 'used') mustRun(prepared.session);
        if (!isReleased(prepared)) await textWasApproved(ctx, prepared);
        ctx.show({ session: prepared.session.id });
        return { what: saysWrite(prepared) };
      },

      async run(ctx, input): Promise<Acted> {
        // Two writes of one session at once take their turns.
        await findSession(ctx, input.session_id, true);
        const prepared = await prepareWrite(ctx, input);
        const { session, payload, carries } = prepared;
        ctx.show({ session: session.id });
        aboutSession(ctx, session);
        if (carries !== null && isReleased(prepared)) {
          if (carries.state !== 'used') mustRun(session);
          return carryOut(ctx, prepared, carries);
        }
        mustRun(session);
        await textWasApproved(ctx, prepared);
        await notPaused(ctx, prepared);
        const done = await writeOnPage(ctx, { session, payload, once: onceOf(prepared) });
        if (done.state === 'handoff') return { ...nothing, session_id: session.id, ...done };
        const placement_id = await recordSubmission(ctx, prepared, done.url);
        return { ...nothing, session_id: session.id, ...done, placement_id };
      },
    },
  },
});
