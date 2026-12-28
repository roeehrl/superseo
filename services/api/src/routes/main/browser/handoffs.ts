/** The hand-offs of `browser`: asking a person, the list of those who wait, and naming who takes one. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/browser';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { goOnWithTask, holdForPerson } from '../../../domain/browser/hold.ts';
import {
  findHandoff,
  findSession,
  type HandoffRow,
  type SessionRow,
  showHandoff,
  showHandoffs,
} from '../../../domain/browser/records.ts';
import { asksWhetherSent, settleWrite } from '../../../domain/browser/settling.ts';
import { finishSignIn } from '../../../domain/browser/sign-ins.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** The hand-off as its own operations answer it. Only one that still waits has something to ask. */
const showAsked = async (ctx: ReadContext, handoff: HandoffRow) => ({
  ...(await showHandoff(ctx, handoff)),
  asks_whether_sent: ['open', 'taken'].includes(handoff.state)
    ? await asksWhetherSent(ctx, handoff.session_id)
    : false,
});

export const handoffs = mainPart(contracts, {
  'browser.handoff_open': {
    async run(ctx, input) {
      const session = await findSession(ctx, input.session_id, true);
      const { handoff, is_new } = await holdForPerson(ctx, session, {
        reason: input.reason,
        detail: input.detail,
        origin: URL.parse(input.address ?? '')?.origin ?? null,
      });
      if (!is_new) ctx.unchanged();
      ctx.show({ session: session.id });
      return showAsked(ctx, handoff);
    },
  },

  'browser.handoff_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const after = readCursor(input.cursor);
      const productId = input.product_id ?? ctx.productId;
      const rows = await ctx.trx
        .selectFrom('handoffs')
        .innerJoin('browser_sessions as session', (join) =>
          join
            .onRef('session.id', '=', 'handoffs.session_id')
            .onRef('session.org_id', '=', 'handoffs.org_id'),
        )
        .selectAll('handoffs')
        .where('handoffs.org_id', '=', ctx.orgId)
        .where('handoffs.state', '=', 'open')
        .$if(productId !== null, (query) => query.where('session.product_id', '=', productId))
        .$if(input.account_id !== undefined, (query) =>
          query.where('session.account_id', '=', input.account_id ?? null),
        )
        .$if(input.assigned_to_me === true, (query) =>
          query.where('handoffs.assigned_to', '=', ctx.who.membership_id),
        )
        .where(isAfter('handoffs.opened_at', 'handoffs.id', after))
        .orderBy('handoffs.opened_at', 'desc')
        .orderBy('handoffs.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = rows.slice(0, input.limit);
      const held =
        shown.length === 0
          ? []
          : await ctx.trx
              .selectFrom('browser_sessions')
              .selectAll()
              .where('org_id', '=', ctx.orgId)
              .where(
                'id',
                'in',
                shown.map((row) => row.session_id),
              )
              .execute();
      const sessionOf = new Map(held.map((session) => [session.id, session]));
      const lines = await showHandoffs(
        ctx,
        shown.map((handoff: HandoffRow) => ({
          handoff,
          session: sessionOf.get(handoff.session_id) as SessionRow,
        })),
      );
      const asked: boolean[] = [];
      for (const { session_id } of shown) asked.push(await asksWhetherSent(ctx, session_id));
      const lineOf = new Map(
        lines.map((line, index) => [line.id, { ...line, asks_whether_sent: asked[index] ?? false }]),
      );
      return toPage(
        rows,
        input.limit,
        (row) => [row.opened_at, row.id],
        (row) => lineOf.get(row.id) as (typeof lines)[number] & { asks_whether_sent: boolean },
      );
    },
  },

  'browser.handoff_assign': {
    async run(ctx, input) {
      const { handoff, session } = await findHandoff(ctx, input.handoff_id, true);
      if (handoff.state !== 'open') {
        throw refuse.state(
          handoff.state,
          'Only a hand-off that nobody has taken is given to somebody.',
          'browser.session_get',
        );
      }
      const member = await ctx.trx
        .selectFrom('memberships')
        .select('role')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', input.membership_id)
        .where('state', '=', 'active')
        .executeTakeFirst();
      if (member === undefined) throw refuse.notFound('member');
      if (member.role === 'viewer') {
        throw refuse.invalid('membership_id', 'A Viewer takes no hand-off. Name a member.');
      }
      ctx.show({ session: session.id });
      if (handoff.assigned_to === input.membership_id) {
        ctx.unchanged();
        return showAsked(ctx, handoff);
      }
      await ctx.transition({
        table: 'handoffs',
        id: handoff.id,
        from: ['open'],
        to: 'open',
        set: { assigned_to: input.membership_id },
      });
      return showAsked(ctx, (await findHandoff(ctx, handoff.id)).handoff);
    },
  },

  'browser.handoff_take': {
    async run(ctx, input) {
      const { handoff, session } = await findHandoff(ctx, input.handoff_id, true);
      ctx.show({ session: session.id });
      if (handoff.state === 'taken') {
        if (handoff.taken_by !== ctx.who.membership_id) {
          throw refuse.state('taken', 'Another person holds it.', 'browser.session_get');
        }
        ctx.unchanged();
        return showAsked(ctx, handoff);
      }
      // The timer comes once a minute, and the hour is over when it is over.
      if (handoff.state !== 'open' || handoff.lapses_at <= ctx.now) {
        throw refuse.state(
          handoff.state === 'open' ? 'lapsed' : handoff.state,
          'This hand-off has ended. The task is tried again and asks once more if it has to.',
          'browser.handoff_list',
        );
      }
      await ctx.transition({ table: 'handoffs', id: handoff.id, from: ['open'], to: 'taken' });
      return showAsked(ctx, (await findHandoff(ctx, handoff.id)).handoff);
    },
  },

  'browser.handoff_return': {
    async run(ctx, input) {
      const { handoff, session } = await findHandoff(ctx, input.handoff_id, true);
      ctx.show({ session: session.id });
      if (handoff.state !== 'taken') {
        throw refuse.state(
          handoff.state,
          'Only the person who took it hands it back.',
          handoff.state === 'open' ? 'browser.handoff_take' : 'browser.session_get',
        );
      }
      if (input.url !== undefined && input.was_sent !== true) {
        throw refuse.invalid('url', 'An address is given for what was sent. Say `was_sent` with it.');
      }
      await ctx.transition({ table: 'handoffs', id: handoff.id, from: ['taken'], to: 'returned' });
      const held = ctx.now.getTime() - handoff.opened_at.getTime();
      await ctx.transition({
        table: 'browser_sessions',
        id: session.id,
        from: ['handoff'],
        to: 'running',
        // The 15 minutes of work do not run while the session is held (21 section 14).
        set:
          session.deadline_at === null ? {} : { deadline_at: new Date(session.deadline_at.getTime() + held) },
      });
      await finishSignIn(ctx, session, handoff);
      const { was_sent, url } = input;
      await settleWrite(ctx, session, was_sent === undefined ? null : { was_sent, url });
      await goOnWithTask(ctx, session);
      return showAsked(ctx, (await findHandoff(ctx, handoff.id)).handoff);
    },
  },
});
