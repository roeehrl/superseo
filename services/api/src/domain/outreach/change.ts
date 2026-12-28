/** Making a sequence and changing it. Chapter 14 section 6, chapter 21 section 12 rows 1, 5 and 10. */
import { isDeepStrictEqual } from 'node:util';
import { emailPacing } from '@superseo/api-contract/manifest/guardrails';
import type { SequenceState } from '@superseo/api-contract/manifest/machines/sequence';
import { refuse } from '@superseo/api-contract/ops';
import type { sequenceStepInputSchema } from '@superseo/api-contract/ops/main/outreach';
import { type JsonObject, type JsonValue, json, type Sequences, type Trx } from '@superseo/db';
import type { Selectable, Updateable } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { writeMessages } from './messages.ts';
import type { SequenceRow } from './sequence.ts';
import { checkTags, type StepText, type Writer, writtenOver } from './text.ts';
import { keepText } from './text-draft.ts';

type GivenStep = z.output<typeof sequenceStepInputSchema>;
interface Step extends StepText {
  readonly wait_days: number;
}

/** The steps in their places: from 1 without a gap, the subject on the first, and a wait on each later one. */
function readSteps(given: readonly GivenStep[]): Step[] {
  const steps = given
    .map(({ position, ...step }, index) => ({ ...step, position: position ?? index + 1 }))
    .sort((a, b) => a.position - b.position);
  if (steps.some(({ position }, index) => position !== index + 1)) {
    throw refuse.invalid('steps', 'Number the steps from 1, each once and without a gap.');
  }
  for (const { position, subject, wait_days } of steps) {
    if (position === 1 && wait_days !== 0) {
      throw refuse.invalid('steps', 'The first step waits for nothing. Set its wait to 0.');
    }
    if (position > 1 && subject !== null) {
      throw refuse.invalid(
        'steps',
        'A later step is a reply in the thread and keeps the subject of the first.',
      );
    }
  }
  checkTags(steps);
  return steps;
}

const heldSteps = (trx: Trx, orgId: string, sequenceId: string) =>
  trx
    .selectFrom('sequence_steps')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('sequence_id', '=', sequenceId)
    .orderBy('position')
    .execute();
type HeldStep = Awaited<ReturnType<typeof heldSteps>>[number];

const isSame = (held: readonly HeldStep[], steps: readonly Step[]): boolean =>
  held.length === steps.length &&
  steps.every((step, index) => {
    const row = held[index];
    return row?.subject === step.subject && row.body === step.body && row.wait_days === step.wait_days;
  });

/** Writes the steps by their places. One that somebody was sent stays: its text is what they have. */
async function writeSteps(
  ctx: WriteContext,
  sequenceId: string,
  held: readonly HeldStep[],
  steps: readonly Step[],
  writer: Writer,
): Promise<void> {
  const gone = held.slice(steps.length);
  if (gone.length > 0) {
    const sent = await ctx.trx
      .selectFrom('sequence_messages')
      .select('position')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_id', '=', sequenceId)
      .where('state', 'in', ['sent', 'bounced'])
      .where('position', '>', steps.length)
      .limit(1)
      .executeTakeFirst();
    if (sent !== undefined) {
      throw refuse.invalid('steps', `Step ${sent.position} was sent to somebody, so it stays.`);
    }
    await ctx.trx
      .deleteFrom('sequence_steps')
      .where('org_id', '=', ctx.orgId)
      .where('sequence_id', '=', sequenceId)
      .where('position', '>', steps.length)
      .execute();
  }
  for (const [index, step] of steps.entries()) {
    const row = held[index];
    const { suggested, ...author } = writtenOver(
      row === undefined ? null : { ...row, text: row.body, suggested: row.suggested_body },
      step.body,
      writer,
    );
    const values = { ...step, ...author, suggested_body: suggested };
    if (row === undefined) {
      await ctx.trx
        .insertInto('sequence_steps')
        .values({ org_id: ctx.orgId, sequence_id: sequenceId, ...values })
        .execute();
    } else {
      await ctx.trx
        .updateTable('sequence_steps')
        .set(values)
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', row.id)
        .execute();
    }
  }
}

/** The mailbox that a sequence is to send from: one of the organization's own that was not removed. */
async function checkMailbox(ctx: ReadContext, id: string): Promise<void> {
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('mailbox');
  if (row.state === 'removed') {
    throw refuse.state(
      'removed',
      'The mailbox was disconnected. Choose another one.',
      'outreach.mailbox_list',
    );
  }
}

/** Every fact that a text rests on is one of the product's own, or of the whole organization. */
async function checkFacts(ctx: ReadContext, productId: string, used: readonly { fact_id: string }[]) {
  const wanted = [...new Set(used.map(({ fact_id }) => fact_id))];
  if (wanted.length === 0) return;
  const found = await ctx.trx
    .selectFrom('facts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', wanted)
    .where((eb) => eb.or([eb('product_id', '=', productId), eb('product_id', 'is', null)]))
    .execute();
  if (found.length < wanted.length) throw refuse.notFound('fact');
}

function checkDates(now: Date, from: Date | null, to: Date | null): void {
  if (to === null) return;
  if (to <= now) throw refuse.invalid('not_after', 'The end has passed. Choose a later one.');
  if (from !== null && to <= from) throw refuse.invalid('not_after', 'The end comes after the start.');
}

const dateOf = (text: string | null): Date | null => (text === null ? null : new Date(text));

const kindWords: Readonly<Record<string, string>> = {
  buyer: 'Buyers',
  partner: 'Partners',
  editor: 'Editors',
  creator: 'Creators',
  reviewer: 'Reviewers',
  curator: 'Curators',
};

export interface Given {
  readonly name?: string | undefined;
  readonly mailbox_id?: string | null | undefined;
  readonly cap_per_day?: number | undefined;
  readonly not_before?: string | null | undefined;
  readonly not_after?: string | null | undefined;
  readonly sending_hours?: Readonly<Record<string, unknown>> | null | undefined;
  readonly opt_out_line?: string | undefined;
  readonly steps?: readonly GivenStep[] | undefined;
  readonly language?: string | undefined;
  readonly facts_used?: readonly { claim: string; fact_id: string }[] | undefined;
  readonly claims_left_out?: readonly { claim: string; why: string }[] | undefined;
  readonly note?: string | undefined;
}
export interface NewSequence extends Given {
  readonly product_id: string;
  readonly lead_kind: string;
  readonly campaign_id: string | null;
}

/** Makes one in Draft. Nobody is in it yet, and nothing of it is sent before a release. */
export async function makeSequence(
  ctx: WriteContext,
  given: NewSequence,
  writer: Writer & { readonly run_id: string | null },
): Promise<string> {
  const { trx, orgId } = ctx;
  const product = await trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', orgId)
    .where('id', '=', given.product_id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  if (product.state === 'archived') throw refuse.state('archived', 'The product is archived.');
  let named = '';
  if (given.campaign_id !== null) {
    const campaign = await trx
      .selectFrom('campaigns')
      .select(['name', 'product_id'])
      .where('org_id', '=', orgId)
      .where('id', '=', given.campaign_id)
      .executeTakeFirst();
    if (campaign === undefined) throw refuse.notFound('campaign');
    if (campaign.product_id !== given.product_id) {
      ctx.inScope(campaign.product_id);
      throw refuse.invalid('campaign_id', 'The campaign is of another product.');
    }
    named = `${campaign.name}: `;
  }
  const mailboxes = await trx
    .selectFrom('mailboxes')
    .select(['id', 'cap_today'])
    .where('org_id', '=', orgId)
    .where('state', '<>', 'removed')
    .execute();
  const mailbox_id =
    given.mailbox_id === undefined
      ? mailboxes.length === 1
        ? (mailboxes[0]?.id ?? null)
        : null
      : given.mailbox_id;
  if (mailbox_id !== null) await checkMailbox(ctx, mailbox_id);
  const steps = readSteps(given.steps ?? []);
  await checkFacts(ctx, given.product_id, given.facts_used ?? []);
  const not_before = dateOf(given.not_before ?? null);
  const not_after = dateOf(given.not_after ?? null);
  checkDates(ctx.now, not_before, not_after);
  const id = ctx.ids.next();
  await trx
    .insertInto('sequences')
    .values({
      id,
      org_id: orgId,
      product_id: given.product_id,
      campaign_id: given.campaign_id,
      name: given.name ?? `${named}${kindWords[given.lead_kind] ?? given.lead_kind}`,
      lead_kind: given.lead_kind,
      mailbox_id,
      cap_per_day:
        given.cap_per_day ??
        mailboxes.find((mailbox) => mailbox.id === mailbox_id)?.cap_today ??
        emailPacing.ramp[0],
      not_before,
      not_after,
      sending_hours: given.sending_hours == null ? null : json(given.sending_hours as JsonObject),
      opt_out_line: given.opt_out_line ?? null,
      language: given.language ?? null,
      facts_used: json<JsonValue>((given.facts_used ?? []).map((one) => ({ ...one }))),
      claims_left_out: json<JsonValue>((given.claims_left_out ?? []).map((one) => ({ ...one }))),
      note: given.note ?? null,
      created_by: ctx.who.membership_id,
      created_via_login_id: ctx.who.login_id,
      created_by_agent: ctx.caller.kind === 'person_agent',
      created_run_id: writer.run_id,
    })
    .execute();
  await writeSteps(ctx, id, [], steps, writer);
  await ctx.created({ table: 'sequences', id, state: 'draft', product_id: given.product_id });
  return id;
}

/** Only what differs from the row, and whether a person has to approve it again (21 section 12 row 10). */
function differences(row: SequenceRow, given: Given) {
  const set: Record<string, unknown> = {};
  let asks_more = false;
  const put = (key: keyof Selectable<Sequences>, value: unknown, more: boolean) => {
    set[key] = value;
    asks_more ||= more;
  };
  const later = (a: Date | null, b: Date | null, whenNone: number) =>
    (a?.getTime() ?? whenNone) > (b?.getTime() ?? whenNone);
  const differs = (a: unknown, b: unknown) => !isDeepStrictEqual(a, b);
  if (given.name !== undefined && given.name !== row.name) put('name', given.name, false);
  if (given.note !== undefined && given.note !== row.note) put('note', given.note, false);
  if (given.mailbox_id !== undefined && given.mailbox_id !== row.mailbox_id) {
    put('mailbox_id', given.mailbox_id, true);
  }
  if (given.cap_per_day !== undefined && given.cap_per_day !== row.cap_per_day) {
    put('cap_per_day', given.cap_per_day, given.cap_per_day > row.cap_per_day);
  }
  if (given.not_before !== undefined) {
    const from = dateOf(given.not_before);
    if (from?.getTime() !== row.not_before?.getTime()) {
      put('not_before', from, later(row.not_before, from, Number.NEGATIVE_INFINITY));
    }
  }
  if (given.not_after !== undefined) {
    const to = dateOf(given.not_after);
    if (to?.getTime() !== row.not_after?.getTime()) {
      put('not_after', to, later(to, row.not_after, Number.POSITIVE_INFINITY));
    }
  }
  if (given.sending_hours !== undefined && differs(given.sending_hours, row.sending_hours)) {
    put('sending_hours', given.sending_hours === null ? null : json(given.sending_hours), true);
  }
  if (given.opt_out_line !== undefined && given.opt_out_line !== row.opt_out_line) {
    put('opt_out_line', given.opt_out_line, true);
  }
  if (given.language !== undefined && given.language !== row.language) put('language', given.language, true);
  for (const key of ['facts_used', 'claims_left_out'] as const) {
    const value = given[key];
    if (value !== undefined && differs(value, row[key])) put(key, json(value), true);
  }
  return { set, asks_more };
}

const returned = 'It was changed, and needs a new approval';

/**
 * Changes a sequence. In Draft everything can change. One that waits for its approval goes back to Draft, and the
 * request is withdrawn. One that was released takes less in place: a lower cap, a later start, an earlier end, a
 * name. Whatever else a person approved sends it back to Draft, and what was not sent waits for the new approval.
 */
export async function changeSequence(
  ctx: WriteContext,
  row: SequenceRow,
  given: Given,
  writer: Writer,
): Promise<{ readonly needs_new_approval: boolean }> {
  const { trx, orgId } = ctx;
  const state = row.state as SequenceState;
  if (state === 'finished' || state === 'stopped') {
    throw refuse.state(state, 'It has ended. Make a new sequence.', 'outreach.sequence_create');
  }
  const { set, asks_more } = differences(row, given);
  const held = await heldSteps(trx, orgId, row.id);
  const steps = given.steps === undefined ? null : readSteps(given.steps);
  const newSteps = steps !== null && !isSame(held, steps) ? steps : null;
  if (Object.keys(set).length === 0 && newSteps === null) {
    ctx.unchanged();
    return { needs_new_approval: false };
  }
  if (typeof set.mailbox_id === 'string') await checkMailbox(ctx, set.mailbox_id);
  if (set.facts_used !== undefined) await checkFacts(ctx, row.product_id, given.facts_used ?? []);
  if (set.not_before !== undefined || set.not_after !== undefined) {
    checkDates(
      ctx.now,
      set.not_before === undefined ? row.not_before : (set.not_before as Date | null),
      set.not_after === undefined ? row.not_after : (set.not_after as Date | null),
    );
  }
  const more = asks_more || newSteps !== null;
  if (more && (state === 'paused' || state === 'paused_itself')) {
    throw refuse.state(
      state.replaceAll('_', ' '),
      'While it is paused it can only be made to send less. Resume it first, or stop it and make a new one.',
      'outreach.sequence_resume',
    );
  }
  const returns = state === 'waiting_for_approval' || (state === 'running' && more);
  if (returns) {
    await cancelAbout(
      deskOf(ctx),
      { record: { kind: 'sequence', id: row.id } },
      { reason: 'The sequence was changed', keepsRecords: true },
    );
  }
  const agentEdit =
    ctx.caller.kind === 'person_agent'
      ? {
          created_by_agent: true,
          ...(ctx.who.login_id === null ? {} : { created_via_login_id: ctx.who.login_id }),
        }
      : {};
  if (newSteps !== null) await writeSteps(ctx, row.id, held, newSteps, writer);
  if (returns) {
    await ctx.transition({
      table: 'sequences',
      id: row.id,
      from: [state],
      to: 'draft',
      set: { ...set, ...agentEdit, approval_id: null, payload_hash: null, state_reason: returned },
    });
  } else {
    if (Object.keys(set).length > 0 || Object.keys(agentEdit).length > 0) {
      await trx
        .updateTable('sequences')
        .set({ ...(set as Updateable<Sequences>), ...agentEdit })
        .where('org_id', '=', orgId)
        .where('id', '=', row.id)
        .execute();
    }
    ctx.record({ kind: 'sequence', id: row.id, name: given.name ?? row.name });
  }
  const rewrites = [set.opt_out_line, set.mailbox_id].some((value) => value !== undefined);
  if (returns || newSteps !== null || rewrites) await writeMessages(ctx, row.id);
  if (returns || state === 'draft') await keepText(ctx, row.id);
  return { needs_new_approval: returns };
}
