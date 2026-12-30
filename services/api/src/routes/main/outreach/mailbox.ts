/** The mailboxes: reading, checking, setting, pausing and resuming. Chapter 14 section 4, 21 section 13. */
import { isDeepStrictEqual } from 'node:util';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/outreach';
import { json } from '@superseo/db';
import { ceilingRefused, withCeiling } from '@superseo/guardrails/sending';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  afterResume,
  findMailbox,
  holdPeople,
  type MailboxRow,
  mailboxDetail,
  mailboxPlatformHold,
  pausesOf,
  releasePeople,
  resumeProblem,
  sequencesOn,
  showMailbox,
  showMailboxes,
  standingCauses,
  storedPauseShape,
  withdrawRequestsOf,
} from '../../../domain/outreach/index.ts';
import { deskOf } from '../../../domain/release/desk.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

const connected = (row: MailboxRow): MailboxRow => {
  if (row.state !== 'removed') return row;
  throw refuse.state('removed', 'The mailbox was disconnected. Connect it again.', 'connection.connect');
};

/** The job of one mailbox is there once: a second request before it has run is the same request. */
const queueChecks = (ctx: WriteContext, id: string) =>
  ctx.enqueue({
    kind: 'mail.check_sending',
    payload: { mailbox_id: id },
    key: `mail.check_sending:${id}`,
    queue: `mailbox:${id}`,
  });

/** Refuses whoever may not start it now, and says why. Answers the row, which a change locks. */
async function mayResume(ctx: ReadContext, id: string, lock: boolean): Promise<MailboxRow> {
  const row = connected(await findMailbox(ctx, id, lock));
  if (row.state !== 'paused' && row.state !== 'paused_itself') {
    if (row.state === 'reconnect_needed') {
      throw refuse.state('reconnect needed', 'Connect the mailbox again first.', 'connection.reconnect');
    }
    throw refuse.state(row.state.replaceAll('_', ' '), 'Only a mailbox that is paused is started again.');
  }
  const why = await resumeProblem(ctx, row);
  if (why === null) return row;
  if (await mailboxPlatformHold(ctx, id)) throw refuse.paused(why);
  if ((await standingCauses(ctx, row)).some(({ level, ends }) => level === 3 && ends !== 'person')) {
    throw refuse.state('paused', why, 'outreach.mailbox_check');
  }
  if (row.resume_not_before !== null && row.resume_not_before > ctx.now) {
    throw refuse.limit(why, row.resume_not_before);
  }
  throw refuse.role('owner', why);
}

export const mailboxes = mainPart(contracts, {
  'outreach.mailbox_list': {
    async run(ctx, input) {
      const query = ctx.trx
        .selectFrom('mailboxes')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(
          'state',
          'in',
          input.states ?? [
            'connecting',
            'checks_failing',
            'ramping',
            'sending',
            'paused_itself',
            'paused',
            'reconnect_needed',
          ],
        );
      const rows = await query
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = new Map((await showMailboxes(ctx, rows)).map((mailbox) => [mailbox.id, mailbox]));
      return toPage(
        rows.filter(({ id }) => shown.has(id)),
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => shown.get(row.id) as NonNullable<ReturnType<typeof shown.get>>,
      );
    },
  },

  'outreach.mailbox_get': {
    run: async (ctx, input) => mailboxDetail(ctx, await findMailbox(ctx, input.mailbox_id)),
  },

  'outreach.mailbox_check': {
    async run(ctx, input) {
      const row = connected(await findMailbox(ctx, input.mailbox_id));
      if (row.state === 'reconnect_needed') {
        throw refuse.state('reconnect needed', 'Connect the mailbox again first.', 'connection.reconnect');
      }
      await queueChecks(ctx, row.id);
      ctx.record({ kind: 'mailbox', id: row.id, name: row.address });
      const { checks } = await mailboxDetail(ctx, row);
      return { mailbox_id: row.id, checks, asked_at: ctx.now };
    },
  },

  'outreach.mailbox_update': {
    async run(
      ctx,
      { mailbox_id, sending_hours, sender_name, cap_ceiling, header_unsubscribe, add_send_as_address },
    ) {
      if (
        [sending_hours, sender_name, cap_ceiling, header_unsubscribe, add_send_as_address].every(
          (value) => value === undefined,
        )
      ) {
        throw refuse.invalid('mailbox_id', 'Give at least one thing to change.');
      }
      const row = connected(await findMailbox(ctx, mailbox_id, true));
      if (add_send_as_address !== undefined) {
        const aliasAddress = add_send_as_address.trim().toLowerCase();
        if (row.connection_id === null) {
          throw refuse.state('no connection', 'This mailbox has no backing Gmail connection.');
        }
        const existingAlias = await ctx.trx
          .selectFrom('mailboxes')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('address', '=', aliasAddress)
          .where('state', '<>', 'removed')
          .executeTakeFirst();
        if (existingAlias !== undefined) {
          throw refuse.state('connected', `${aliasAddress} is already configured as a mailbox.`);
        }
        const aliasDomain = aliasAddress.slice(aliasAddress.lastIndexOf('@') + 1);
        const freeDomains = new Set(['gmail.com', 'googlemail.com']);
        const newId = ctx.ids.next();
        await ctx.trx
          .insertInto('mailboxes')
          .values({
            id: newId,
            org_id: ctx.orgId,
            connection_id: row.connection_id,
            owner_member_id: row.owner_member_id,
            address: aliasAddress,
            domain: aliasDomain,
            is_free_address: freeDomains.has(aliasDomain),
            sender_name: sender_name ?? '',
            state: 'connecting',
            consent_expires_at: row.consent_expires_at,
          })
          .execute();
        await ctx.created({ table: 'mailboxes', id: newId, state: 'connecting' });
        await queueChecks(ctx, newId);
        ctx.record({ kind: 'mailbox', id: newId, name: aliasAddress });
        return showMailbox(ctx, newId);
      }
      if (cap_ceiling !== undefined) {
        const why = ceilingRefused(row, cap_ceiling);
        if (why !== null) throw refuse.limit(why);
      }
      const { ramp_step, ...ramp } = withCeiling(row, cap_ceiling ?? row.cap_ceiling);
      await ctx.trx
        .updateTable('mailboxes')
        .set({
          cap_ceiling: ramp.cap_ceiling,
          cap_today: ramp.cap_today,
          clean_weeks_at_ceiling: ramp.clean_weeks_at_ceiling,
          ramp_step,
          sender_name: sender_name ?? row.sender_name,
          header_unsubscribe: header_unsubscribe ?? row.header_unsubscribe,
          ...(sending_hours === undefined ? {} : { sending_hours: json(sending_hours) }),
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', row.id)
        .execute();
      await withdrawRequestsOf(ctx, row.id, {
        name: sender_name !== undefined && sender_name !== row.sender_name,
        hours: sending_hours !== undefined && !isDeepStrictEqual(sending_hours, row.sending_hours),
      });
      // The name of the sender is one of the checks.
      if (sender_name !== undefined && sender_name !== row.sender_name && row.state !== 'reconnect_needed') {
        await queueChecks(ctx, row.id);
      }
      ctx.record({ kind: 'mailbox', id: row.id, name: row.address });
      return showMailbox(ctx, row.id);
    },
  },

  'outreach.mailbox_pause': {
    async run(ctx, input) {
      const row = connected(await findMailbox(ctx, input.mailbox_id, true));
      if (row.state !== 'ramping' && row.state !== 'sending') {
        throw refuse.state(
          row.state.replaceAll('_', ' '),
          'It sends nothing now, so there is nothing to pause.',
          'outreach.mailbox_get',
        );
      }
      const sequences_paused = await sequencesOn(ctx, row.id, 'running');
      const people_held = await holdPeople(deskOf(ctx), row.id, 'mailbox_stopped');
      const pause = storedPauseShape.parse({
        at: ctx.now.toISOString(),
        why: input.reason,
        by: ctx.who.membership_id,
        via_login_id: ctx.who.login_id,
        people_held,
        cap_before: row.cap_today,
      });
      await ctx.transition({
        table: 'mailboxes',
        id: row.id,
        from: ['ramping', 'sending'],
        to: 'paused',
        set: {
          state_reason: input.reason === '' ? null : input.reason,
          pause_history: json([...pausesOf(row.pause_history), pause]),
        },
      });
      ctx.audit({
        reason: input.reason,
        details: { people_held, sequence_ids: sequences_paused.map(({ id }) => id) },
      });
      return { mailbox: await showMailbox(ctx, row.id), people_held, sequences_paused };
    },
  },

  'outreach.mailbox_resume': {
    async would(ctx, input) {
      const row = await mayResume(ctx, input.mailbox_id, false);
      const { ramp } = afterResume(row);
      const { people } = await ctx.trx
        .selectFrom('sequence_enrollments as e')
        .innerJoin('sequences as s', (join) =>
          join.onRef('s.org_id', '=', 'e.org_id').onRef('s.id', '=', 'e.sequence_id'),
        )
        .select(({ fn }) => fn.countAll<string>().as('people'))
        .where('e.org_id', '=', ctx.orgId)
        .where('s.mailbox_id', '=', row.id)
        .where('e.state', '=', 'held')
        .where('e.held_reason', '=', 'mailbox_stopped')
        .executeTakeFirstOrThrow();
      const waiting = await sequencesOn(ctx, row.id, 'paused_itself');
      const next =
        waiting.length === 0
          ? ''
          : ` These sequences paused themselves and are resumed one by one: ${waiting.map(({ name }) => `"${name}"`).join(', ')}.`;
      const before = ramp.cap_today === row.cap_today ? '' : `, where it sent ${row.cap_today} before`;
      return {
        what: `${row.address} starts sending again, ${ramp.cap_today} a day at most${before}. People who were held and go on: ${people}. What was missed is not caught up.${next}`,
      };
    },
    async run(ctx, input) {
      const row = await mayResume(ctx, input.mailbox_id, true);
      const { to, ramp } = afterResume(row);
      const pauses = pausesOf(row.pause_history);
      const last = pauses.at(-1);
      const pause_history =
        last === undefined || last.resumed_at !== null
          ? pauses
          : [
              ...pauses.slice(0, -1),
              {
                ...last,
                resumed_at: ctx.now.toISOString(),
                resumed_by: ctx.who.membership_id,
                cap_after: ramp.cap_today,
              },
            ];
      await ctx.transition({
        table: 'mailboxes',
        id: row.id,
        from: [row.state],
        to,
        set: {
          ...ramp,
          state_reason: null,
          // A week in which it paused itself does not count, so the ramp counts from today (14 section 4.3).
          ...(row.state === 'paused_itself' ? { ramp_week_started_at: ctx.now } : {}),
          pause_history: json(pause_history),
        },
      });
      const people_scheduled = await releasePeople(deskOf(ctx), row.id, 'mailbox_stopped');
      ctx.audit({ details: { cap_before: row.cap_today, cap_after: ramp.cap_today, people_scheduled } });
      return {
        mailbox: await showMailbox(ctx, row.id),
        people_scheduled,
        sequences_waiting: await sequencesOn(ctx, row.id, 'paused_itself'),
      };
    },
  },
});
