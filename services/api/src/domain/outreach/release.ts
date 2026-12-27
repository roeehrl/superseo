/**
 * The release of a sequence and what comes after it: asking for it, starting, resuming and ending. Chapter 14
 * sections 6.4 to 6.7, chapter 21 section 12 rows 2 to 13.
 */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ActsOn, ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import { json } from '@superseo/db';
import { perDay } from '@superseo/guardrails/sending';
import type { ReadContext, WriteContext } from '../../context.ts';
import { canonicalJson, hashOf } from '../../pipeline/canonical.ts';
import { byWhom, deskOf, follow } from '../release/desk.ts';
import { sendingStates } from '../release/fit.ts';
import { payloadHash, shownHash } from '../release/payload.ts';
import { cancelAbout } from '../release/requests.ts';
import { checkMailboxAgain } from './mailbox.ts';
import { openStates, stopPeople } from './people.ts';
import {
  checksOfPlan,
  expectOf,
  factProblems,
  firstOf,
  type Loaded,
  lastOf,
  loadPlan,
  messagePayload,
  type Placed,
  type Plan,
  type Problem,
  payloadOf,
  pendingFor,
  peopleProblems,
  place,
  planOf,
  problemsOf,
  type SequencePayload,
  stoppedAbove,
} from './plan.ts';
import { findSequence, type SequenceRow, showSequences } from './sequence.ts';
import { coveringNow, standingKindFor } from './standing.ts';
import { dropText, mailPlace, textToRelease } from './text-draft.ts';

type Preview = Wire<MainData<'outreach.sequence_preview'>>;
type Started = Wire<MainData<'outreach.sequence_start'>>;

const released: readonly string[] = ['running', 'paused', 'paused_itself', 'finished', 'stopped'];
const words = (state: string): string => state.replaceAll('_', ' ');

const showResult = ({
  check,
  state,
  flags,
}: {
  readonly check: string;
  readonly state: string;
  readonly flags: readonly { readonly flag: string; readonly words: string; readonly text: string }[];
}) =>
  ({
    check,
    state,
    flags: flags.map((one) => ({ flag: one.flag, words: one.words, text: one.text })),
  }) as Preview['messages'][number]['checks'][number];

/** The payload that a released sequence holds, with its fingerprint. */
async function releasedPayload(ctx: ReadContext, row: SequenceRow) {
  if (row.approval_id === null) return { payload: null, fingerprint: null };
  const held = await ctx.trx
    .selectFrom('approvals')
    .select(['payload', 'payload_hash'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.approval_id)
    .executeTakeFirst();
  return held === undefined
    ? { payload: null, fingerprint: null }
    : { payload: held.payload as unknown as SequencePayload, fingerprint: shownHash(held.payload_hash) };
}

/** `outreach.sequence_preview`: what the start would ask for, and what keeps it from asking. */
export async function previewSequence(ctx: ReadContext, row: SequenceRow): Promise<Preview> {
  const isReleased = released.includes(row.state);
  const plan = await planOf(ctx, row);
  const { loaded, placed } = plan;
  const checks = loaded.messages.length === 0 ? null : await checksOfPlan(ctx, row.id);
  const problems = isReleased ? [] : await problemsOf(ctx, plan, checks);
  const results = new Map(checks?.messages.map((one) => [one.message_id, one.results]));
  const planned = new Map(placed.sends.map(({ person, position, at }) => [`${person}:${position}`, at]));
  const people = new Set(loaded.messages.map(({ enrollment_id }) => enrollment_id)).size;
  const shown = isReleased
    ? await releasedPayload(ctx, row)
    : { payload: plan.payload, fingerprint: plan.hash === null ? null : shownHash(plan.hash) };
  return {
    sequence_id: row.id,
    state: row.state as Preview['state'],
    people_count: people,
    message_count: loaded.messages.length,
    problems: problems.map(({ text }) => text),
    may_start: !isReleased && problems.length === 0,
    plan: {
      days: perDay(placed.sends, loaded.zone),
      first_at: firstOf(placed),
      last_at: lastOf(placed),
      not_after: plan.not_after,
      cap_per_day: row.cap_per_day,
      mailbox_cap: loaded.mailbox?.cap_today ?? 0,
      people_not_placed: placed.not_placed,
    },
    messages: loaded.messages.map((message) => ({
      message_id: message.id,
      enrollment_id: message.enrollment_id,
      person: { id: message.person_id, name: message.name },
      lead: { id: message.lead_id, name: message.lead_name },
      to: message.email ?? '',
      position: message.position,
      subject: message.subject,
      body: message.body,
      planned_at: planned.get(`${message.enrollment_id}:${message.position}`) ?? message.scheduled_at,
      checks: (results.get(message.id) ?? []).map(showResult),
    })),
    lines_check: checks === null ? null : showResult(checks.lines),
    expect: await expectOf(ctx, people),
    ...shown,
  };
}

const refusalOf = ({ text, check, state, operation }: Problem) =>
  check === undefined
    ? refuse.state(state ?? 'not ready', text, operation)
    : refuse.guardrail(check, text, operation === undefined ? {} : { operation });

async function refuseStopped(ctx: ReadContext, row: SequenceRow): Promise<void> {
  const problem = await stoppedAbove(ctx, row);
  if (problem !== null) throw refusalOf(problem);
}

const plain = (fingerprint: string): string => fingerprint.replaceAll(/\s/g, '').toLowerCase();

function mayBeAsked(row: SequenceRow): void {
  if (row.state === 'draft' || row.state === 'waiting_for_approval') return;
  if (row.state === 'running')
    throw refuse.state('running', 'It was released already.', 'outreach.sequence_get');
  if (row.state === 'finished' || row.state === 'stopped') {
    throw refuse.state(row.state, 'It has ended. Make a new sequence.', 'outreach.sequence_create');
  }
  throw refuse.state(words(row.state), 'It was released already. Resume it.', 'outreach.sequence_resume');
}

/** What the autonomy matrix is asked with: the product and the people. */
export async function startActsOn(ctx: ReadContext, sequenceId: string): Promise<ActsOn> {
  const row = await findSequence(ctx, sequenceId);
  const people = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('lead_person_id')
    .distinct()
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', row.id)
    .where('state', 'in', openStates)
    .execute();
  return {
    product_id: row.product_id,
    venue_id: await mailPlace(ctx, row.lead_kind),
    person_ids: people.map(({ lead_person_id }) => lead_person_id),
    record: { kind: 'sequence', id: row.id },
  };
}

/** `outreach.sequence_start`, asked for: exactly what the preview shows, or why it cannot be released. */
export async function askStart(
  ctx: WriteContext,
  input: {
    readonly sequence_id: string;
    readonly fingerprint?: string | undefined;
    readonly note?: string | undefined;
  },
): Promise<ReleaseItem<SequencePayload>> {
  const row = await findSequence(ctx, input.sequence_id, true);
  mayBeAsked(row);
  const plan = await planOf(ctx, row);
  const { loaded, payload, hash } = plan;
  const checks = loaded.messages.length === 0 ? null : await checksOfPlan(ctx, row.id);
  const [problem] = await problemsOf(ctx, plan, checks);
  if (problem !== undefined) throw refusalOf(problem);
  if (payload === null || hash === null) throw refuse.state('empty', 'Add the people it is for.');
  if (input.fingerprint !== undefined && !hash.startsWith(plain(input.fingerprint))) {
    throw refuse.invalid(
      'fingerprint',
      'The plan is another one by now. Preview it again, and start what you saw.',
    );
  }
  await checkMailboxAgain(ctx, loaded.mailbox);
  const version = await textToRelease(ctx, row.id);
  const pending = await pendingFor(ctx, row.id);
  // A request that no version of the text stood behind yet is judged anew once a standing approval may cover it.
  const canLeaveAlone =
    pending !== undefined &&
    pending.draft_version_id === null &&
    version !== null &&
    (await coveringNow(ctx, row)) !== null;
  if (pending !== undefined && (pending.payload_hash !== hash || canLeaveAlone)) {
    await cancelAbout(
      deskOf(ctx),
      { record: { kind: 'sequence', id: row.id } },
      { reason: 'A newer plan of the same sequence was sent for release' },
    );
  }
  return {
    payload,
    product_id: row.product_id,
    campaign_id: row.campaign_id,
    draft_version_id: version,
    record: { kind: 'sequence', id: row.id },
    standing_kind: standingKindFor(row.lead_kind),
    text_kind: 'first_email',
    venue_id: await mailPlace(ctx, row.lead_kind),
    mailbox_id: row.mailbox_id,
    route: 'api',
    sends_total: payload.messages.length,
    note: input.note ?? null,
  };
}

/** Whether the sequence is still the one that was approved. Fewer people are fine, and nothing else is. */
function holdsTo(approved: SequencePayload, loaded: Loaded): boolean {
  const now = payloadOf(loaded, new Date(approved.not_after));
  if (now === null) return false;
  const rest = ({ people: _people, messages: _messages, ...one }: SequencePayload) => canonicalJson(one);
  const known = new Set(approved.messages.map(canonicalJson));
  return rest(now) === rest(approved) && now.messages.every((message) => known.has(canonicalJson(message)));
}

const keyOf = (person: string, position: number): string => `${person}:${position}`;

/** Writes the times of a plan on the emails and on the people. With `freezes` the texts are held as approved. */
async function writePlan(ctx: WriteContext, loaded: Loaded, placed: Placed, freezes: boolean): Promise<void> {
  const messages = new Map(loaded.messages.map((one) => [keyOf(one.enrollment_id, one.position), one]));
  const next = new Map<string, Date>();
  for (const { person, position, at } of placed.sends) {
    const message = messages.get(keyOf(person, position));
    if (message === undefined) continue;
    // One that is tried again leaves no sooner than its next try.
    const leaves_at = message.next_try_at === null ? at : later(at, message.next_try_at);
    await ctx.trx
      .updateTable('sequence_messages')
      .set({
        scheduled_at: at,
        ...(message.state === 'retrying' ? { next_try_at: leaves_at } : {}),
        ...(freezes ? { frozen_at: ctx.now, message_hash: hashOf(messagePayload(message)) } : {}),
      })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', message.id)
      .execute();
    if (leaves_at < (next.get(person) ?? new Date(8.64e15))) next.set(person, leaves_at);
  }
  for (const [id, next_send_at] of next) {
    await ctx.trx
      .updateTable('sequence_enrollments')
      .set({ next_send_at })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .where('state', 'in', ['scheduled', 'waiting'])
      .execute();
  }
}

/** The leads of a sequence that was released are in a sequence from now on. Chapter 14 section 3.3. */
async function moveLeads(ctx: WriteContext, row: SequenceRow, loaded: Loaded): Promise<void> {
  const desk = deskOf(ctx);
  const { by, via, run } = byWhom(desk);
  for (const lead_id of new Set(loaded.messages.map((message) => message.lead_id))) {
    const moved = await follow(desk, 'leads', lead_id, {
      from: ['qualified'],
      to: 'in_sequence',
      event: 'lead.in_sequence',
      params: { sequence_id: row.id },
    });
    if (moved === null) continue;
    await ctx.trx
      .insertInto('lead_events')
      .values({
        org_id: ctx.orgId,
        lead_id,
        kind: 'stage_changed',
        happened_at: ctx.now,
        actor_kind: by !== null ? 'person' : run !== null ? 'agent' : 'job',
        done_by: by,
        done_via_login_id: via,
        run_id: run,
        from_stage: 'qualified',
        to_stage: 'in_sequence',
        sequence_id: row.id,
      })
      .execute();
  }
}

const later = (...times: readonly Date[]): Date => new Date(Math.max(...times.map((at) => at.getTime())));

/** `outreach.sequence_start`, approved: the texts are frozen, everybody gets their days, and it runs. */
export async function startSequence(
  ctx: WriteContext,
  item: ApprovedItem<SequencePayload>,
): Promise<Started> {
  const { payload } = item;
  const row = await findSequence(ctx, payload.sequence_id, true);
  mayBeAsked(row);
  await refuseStopped(ctx, row);
  const loaded = await loadPlan(ctx, row);
  if (loaded.messages.length === 0) {
    throw refuse.state('empty', 'Everybody was taken out of it since.', 'outreach.sequence_enroll');
  }
  if (!holdsTo(payload, loaded)) {
    throw refuse.state(
      'another one by now',
      'It was changed since this was asked for. Preview it, and ask again.',
      'outreach.sequence_preview',
    );
  }
  const [person] = await peopleProblems(ctx, loaded);
  if (person !== undefined) throw refusalOf(person);
  if (loaded.mailbox === null || !sendingStates.includes(loaded.mailbox.state)) {
    throw refuse.state(
      words(loaded.mailbox?.state ?? 'without a mailbox'),
      'The mailbox is not sending. Look at its checks on Mailboxes.',
      'outreach.mailbox_get',
    );
  }
  const not_after = new Date(payload.not_after);
  const placed = place(loaded, later(ctx.now, item.leaves_at), not_after);
  if (placed.not_placed > 0) {
    throw refuse.expired(
      'The emails no longer fit before the end that was asked for. Preview it, and ask again.',
      {
        operation: 'outreach.sequence_preview',
      },
    );
  }
  await checkMailboxAgain(ctx, loaded.mailbox);
  await writePlan(ctx, loaded, placed, true);
  await follow(deskOf(ctx), 'sequences', row.id, {
    from: ['draft', 'waiting_for_approval'],
    to: 'running',
    event: 'sequence.started',
    params: { approval_id: item.approval_id },
    set: {
      approval_id: item.approval_id,
      payload_hash: Buffer.from(item.payload_hash, 'hex'),
      not_after,
      // As they were approved: what the mailbox is set to later moves nothing that was released.
      sending_hours: json(payload.sending_hours),
      state_reason: null,
    },
  });
  await moveLeads(ctx, row, loaded);
  const people = new Set(loaded.messages.map(({ enrollment_id }) => enrollment_id)).size;
  ctx.record({ kind: 'sequence', id: row.id, name: row.name, product_id: row.product_id });
  ctx.audit({ details: { approval_id: item.approval_id, people, messages: loaded.messages.length } });
  return {
    sequence_id: row.id,
    state: 'running',
    approval_id: item.approval_id,
    people,
    messages: loaded.messages.length,
    first_at: firstOf(placed),
    last_at: lastOf(placed),
    not_after,
  };
}

export async function showOne(ctx: ReadContext, id: string) {
  const [shown] = await showSequences(ctx, [await findSequence(ctx, id)]);
  return shown as NonNullable<typeof shown>;
}

/** What is left of a paused sequence, planned from now on, or why it cannot go on. */
export async function planToResume(
  ctx: ReadContext,
  row: SequenceRow,
): Promise<Plan['placed'] & { loaded: Loaded }> {
  if (row.state !== 'paused' && row.state !== 'paused_itself') {
    throw refuse.state(
      words(row.state),
      'Only a sequence that is paused can be resumed.',
      'outreach.sequence_get',
    );
  }
  await refuseStopped(ctx, row);
  const loaded = await loadPlan(ctx, row);
  if (loaded.mailbox === null || !sendingStates.includes(loaded.mailbox.state)) {
    throw refuse.state(
      words(row.state),
      `${loaded.mailbox?.address ?? 'Its mailbox'} is still not sending. See to it first.`,
      'outreach.mailbox_get',
    );
  }
  const approval = await ctx.trx
    .selectFrom('approvals')
    .select(['state', 'payload', 'payload_hash', 'use_by'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.approval_id)
    .executeTakeFirst();
  const stands =
    approval !== undefined &&
    (approval.state === 'approved' || approval.state === 'used') &&
    approval.payload_hash === row.payload_hash?.toString('hex') &&
    payloadHash(approval.payload as Record<string, unknown>) === approval.payload_hash;
  if (!stands) {
    throw refuse.state(
      words(row.state),
      'Its approval does not hold any more. Stop it, and make a new sequence for whoever is left.',
      'outreach.sequence_stop',
    );
  }
  if (
    (row.not_after !== null && row.not_after <= ctx.now) ||
    (approval.use_by !== null && approval.use_by <= ctx.now)
  ) {
    throw refuse.expired('Its last day has passed. Make a new sequence for whoever is left.', {
      operation: 'outreach.sequence_create',
    });
  }
  const [fact] = factProblems(ctx, loaded);
  if (fact !== undefined) throw refusalOf(fact);
  const placed = place(loaded, ctx.now, row.not_after);
  if (placed.not_placed > 0) {
    throw refuse.state(
      words(row.state),
      `The dates no longer fit: the emails to ${placed.not_placed} of its people find no day before the end that was approved. Take people out, or stop it and make a new one.`,
      'outreach.sequence_remove',
    );
  }
  return { ...placed, loaded };
}

/** `outreach.sequence_resume`: the same release goes on, and nothing that fell due is caught up. */
export async function resumeSequence(ctx: WriteContext, row: SequenceRow) {
  const { loaded, ...placed } = await planToResume(ctx, row);
  await ctx.transition({
    table: 'sequences',
    id: row.id,
    from: ['paused', 'paused_itself'],
    to: 'running',
    set: { state_reason: null },
  });
  const held = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', row.id)
    .where('state', '=', 'held')
    .where('held_reason', '=', 'sequence_stopped_itself')
    .orderBy('id')
    .execute();
  for (const { id } of held) {
    await follow(deskOf(ctx), 'sequence_enrollments', id, {
      from: ['held'],
      to: 'scheduled',
      set: { held_reason: null, held_until: null },
    });
  }
  await writePlan(ctx, loaded, placed, false);
  return {
    sequence: await showOne(ctx, row.id),
    messages_planned: placed.sends.length,
    next_at: firstOf(placed),
    last_at: lastOf(placed),
  };
}

/** `outreach.sequence_stop`: nobody gets any more of it, and its approval lets nothing out again. */
export async function stopSequence(ctx: WriteContext, row: SequenceRow) {
  const desk = deskOf(ctx);
  const open = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', row.id)
    .where('state', 'in', openStates)
    .orderBy('id')
    .execute();
  await ctx.transition({
    table: 'sequences',
    id: row.id,
    from: ['running', 'paused', 'paused_itself'],
    to: 'stopped',
    set: { state_reason: 'A person ended it' },
  });
  const { people, messages } = await stopPeople(
    desk,
    open.map(({ id }) => id),
    'sequence_stopped',
    'The sequence was stopped',
  );
  await cancelAbout(
    desk,
    { record: { kind: 'sequence', id: row.id } },
    { reason: 'The sequence was stopped', keepsRecords: true },
  );
  await dropText(ctx, row.text_draft_id);
  return { sequence: await showOne(ctx, row.id), people_stopped: people, messages_cancelled: messages };
}

/** Refuses the deletion of anything that was ever released: its record stays. */
export function mayBeDeleted(row: SequenceRow): void {
  if (row.state === 'draft' && row.started_at === null) return;
  throw refuse.state(
    words(row.state),
    row.state === 'waiting_for_approval'
      ? 'Withdraw the request for it first.'
      : 'It was released once, so its record stays. Stop it instead.',
    row.state === 'waiting_for_approval' ? 'approval.cancel' : 'outreach.sequence_stop',
  );
}

export async function deleteSequence(ctx: WriteContext, row: SequenceRow) {
  mayBeDeleted(row);
  await cancelAbout(
    deskOf(ctx),
    { record: { kind: 'sequence', id: row.id } },
    { reason: 'The sequence was deleted', keepsRecords: true },
  );
  await dropText(ctx, row.text_draft_id);
  await ctx.trx.deleteFrom('sequences').where('org_id', '=', ctx.orgId).where('id', '=', row.id).execute();
  ctx.record({ kind: 'sequence', id: row.id, name: row.name, product_id: row.product_id });
  return { sequence_id: row.id, name: row.name };
}
