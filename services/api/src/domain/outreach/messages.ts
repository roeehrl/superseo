/**
 * The messages of a sequence while its text can change. `sequence_messages` has one row for each person and each
 * step that has not left, and holds the whole text as it will be sent. The checks, the preview and the sender
 * read these rows and nothing else, so whatever changes a step, a person or the opt-out line writes them again.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { ReadContext, WriteContext } from '../../context.ts';
import { openStates, unsentStates } from './people.ts';
import { composeMessage } from './text.ts';

interface OptOut {
  readonly link: string;
  readonly token_id: string;
}

/** The part of the connectors port that knows this server's own address, as `returnAddress` does. */
export interface OptOutHost {
  /** The host where `/u/:token` answers, for a mailbox whose own domain has no such record yet. */
  readonly opt_out_host: string;
}

/** The host of the opt-out link: the mailbox's own, or else the platform's. Chapter 14 section 7. */
export const optOutHostOf = (ctx: ReadContext, own: string | null): string | null =>
  own ?? (ctx.connectors as Partial<OptOutHost>).opt_out_host ?? null;

/**
 * The opt-out link of an address: `https://<host>/u/<token>`. Only the hash of the token is kept beside the
 * address, so a link that was made before is read from a text that holds it. Chapter 14 section 7.
 */
export async function optOutOf(
  ctx: ReadContext,
  given: {
    readonly mailbox: { readonly id: string; readonly host: string };
    readonly address: string;
    readonly held: readonly string[];
  },
): Promise<OptOut> {
  const { trx, orgId } = ctx;
  const before = `https://${given.mailbox.host}/u/`;
  const hashOf = (token: string) => createHash('sha256').update(token).digest();
  for (const body of given.held) {
    const at = body.lastIndexOf(before);
    const token = at < 0 ? '' : (/^[\w-]+/.exec(body.slice(at + before.length))?.[0] ?? '');
    if (token === '') continue;
    const known = await trx
      .selectFrom('opt_out_tokens')
      .select('id')
      .where('org_id', '=', orgId)
      .where('token_hash', '=', hashOf(token))
      .where('address', '=', given.address)
      .where('mailbox_id', '=', given.mailbox.id)
      .executeTakeFirst();
    if (known !== undefined) return { link: `${before}${token}`, token_id: known.id };
  }
  const token = randomBytes(24).toString('base64url');
  const { id } = await trx
    .insertInto('opt_out_tokens')
    .values({
      org_id: orgId,
      token_hash: hashOf(token),
      address: given.address,
      mailbox_id: given.mailbox.id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { link: `${before}${token}`, token_id: id };
}

/** Writes the rows anew. The personal line, its fact and its author stay on the row of the first step. */
export async function writeMessages(ctx: WriteContext, sequenceId: string): Promise<void> {
  const { trx, orgId } = ctx;
  const { opt_out_line, mailbox_id, opt_out_host } = await trx
    .selectFrom('sequences as s')
    .leftJoin('mailboxes as m', (join) =>
      join.onRef('m.org_id', '=', 's.org_id').onRef('m.id', '=', 's.mailbox_id'),
    )
    .select(['s.opt_out_line', 's.mailbox_id', 'm.opt_out_host'])
    .where('s.org_id', '=', orgId)
    .where('s.id', '=', sequenceId)
    .executeTakeFirstOrThrow();
  const host = optOutHostOf(ctx, opt_out_host);
  const steps = await trx
    .selectFrom('sequence_steps')
    .select(['id', 'position', 'subject', 'body'])
    .where('org_id', '=', orgId)
    .where('sequence_id', '=', sequenceId)
    .orderBy('position')
    .execute();
  const people = await trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'e.org_id').onRef('l.id', '=', 'e.lead_id'),
    )
    .select(['e.id', 'e.step_sent', 'p.name', 'p.email', 'l.name as lead_name'])
    .where('e.org_id', '=', orgId)
    .where('e.sequence_id', '=', sequenceId)
    .where('e.state', 'in', openStates)
    .orderBy('e.created_at')
    .orderBy('e.id')
    .execute();
  const held = await trx
    .selectFrom('sequence_messages')
    .select(['id', 'enrollment_id', 'position', 'state', 'variable_line', 'body'])
    .where('org_id', '=', orgId)
    .where('sequence_id', '=', sequenceId)
    .execute();
  for (const { id: enrollment_id, step_sent, name, email, lead_name } of people) {
    const own = held.filter((row) => row.enrollment_id === enrollment_id);
    const personal_line = own.find(({ position }) => position === 1)?.variable_line ?? null;
    if (steps.every(({ position }) => position <= step_sent)) continue;
    const optOut =
      mailbox_id === null || host === null || email === null
        ? null
        : await optOutOf(ctx, {
            mailbox: { id: mailbox_id, host },
            address: email,
            held: own.map(({ body }) => body),
          });
    for (const step of steps) {
      if (step.position <= step_sent) continue;
      const text = {
        ...composeMessage(step, { name, lead_name, personal_line }, opt_out_line, optOut?.link ?? null),
        opt_out_token_id: optOut?.token_id ?? null,
      };
      const row = own.find(({ position }) => position === step.position);
      if (row === undefined) {
        await trx
          .insertInto('sequence_messages')
          .values({
            org_id: orgId,
            sequence_id: sequenceId,
            enrollment_id,
            step_id: step.id,
            position: step.position,
            ...text,
          })
          .execute();
      } else if ((unsentStates as readonly string[]).includes(row.state)) {
        // What was frozen for the approval before is a draft again, and gets its hash with the next one.
        await trx
          .updateTable('sequence_messages')
          .set({ ...text, step_id: step.id, frozen_at: null, message_hash: null })
          .where('org_id', '=', orgId)
          .where('id', '=', row.id)
          .execute();
      }
    }
  }
}
