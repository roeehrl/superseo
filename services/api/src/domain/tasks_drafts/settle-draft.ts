/** Runs the checks again, accepts a flag, or drops a draft. Chapter 21 sections 6 and 7, chapter 23 section 11. */
import type { GuardrailCheckKey } from '@superseo/api-contract/manifest/guardrails';
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/draft';
import { acceptRefused, allAccepted } from '@superseo/guardrails';
import { type StoredFlag, storedFlagShape } from '@superseo/guardrails/shapes';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { actOf } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { type DraftView, draftOfVersion, findDraft } from './drafts.ts';
import { offerByHand } from './offer-by-hand.ts';

export type OverrideInput = InputOf<(typeof contracts)['operations']['draft.check_override']>;

const nameOf = (draft: DraftView): string => (draft.title === '' ? 'A draft' : draft.title);
const recorded = (ctx: WriteContext, draft: DraftView) =>
  ctx.record({ kind: 'draft', id: draft.id, name: nameOf(draft), product_id: draft.product_id });

export async function recheckDraft(ctx: WriteContext, draft: DraftView): Promise<void> {
  if (draft.version_id === null) throw refuse.state(draft.state, 'It has no version yet.', 'draft.save');
  if (draft.state === 'sent' || draft.state === 'discarded')
    throw refuse.state(draft.state, 'Its text is not checked any more.', 'draft.get');
  const isAsked = draft.state === 'waiting_approval' || draft.state === 'approved';
  if (isAsked && (await isBound(ctx, draft.version_id)))
    throw refuse.state(
      draft.state.replaceAll('_', ' '),
      'Its checks hold, and they are run again by themselves when something they read changes. Withdraw the request to run them now.',
      'approval.cancel',
    );
  // The checks of its newest version run at this moment.
  if (draft.state === 'drafting') {
    ctx.unchanged();
    return;
  }
  // The request is about an earlier version, and the draft keeps its state while a newer one is checked.
  if (isAsked && draft.check_state === 'checking') {
    ctx.unchanged();
    return;
  }
  recorded(ctx, draft);
  if (!isAsked)
    await ctx.transition({
      table: 'drafts',
      id: draft.id,
      from: ['flagged', 'ready', 'sent_back', 'stale'],
      to: 'drafting',
    });
  await ctx.guardrails.recheck(ctx.port, { draft_version_id: draft.version_id });
  ctx.audit({ details: { version: draft.version, was: draft.state } });
}

/** Whether an open request is about this very version. */
async function isBound(ctx: ReadContext, versionId: string): Promise<boolean> {
  const request = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('draft_version_id', '=', versionId)
    .where('state', 'in', ['pending', 'approved'])
    .limit(1)
    .executeTakeFirst();
  return request !== undefined;
}

const newestOnly = (draft: DraftView, versionId: string): void => {
  if (draft.state === 'sent' || draft.state === 'discarded')
    throw refuse.state(draft.state, 'Nothing of it is accepted any more.', 'draft.get');
  if (draft.version_id !== versionId)
    throw refuse.state('replaced', 'A newer version of the text exists. Look at its own flags.', 'draft.get');
};

/** Why a flag may not be accepted: a rule that nobody accepts, or a check that stands otherwise. */
const refused = (check: GuardrailCheckKey, why: string) =>
  refuse.guardrail(check, why, { operation: 'draft.save', screen: 'Draft' });

const checkName = (key: GuardrailCheckKey): string =>
  guardrailChecks.find((check) => check.key === key)?.name ?? key;

/** What accepting would do. It refuses whatever the change itself refuses. */
export async function wouldOverride(ctx: ReadContext, input: OverrideInput) {
  const draft = await findDraft(ctx, await draftOfVersion(ctx, input.draft_version_id));
  newestOnly(draft, input.draft_version_id);
  const row = await ctx.trx
    .selectFrom('guardrail_checks')
    .select(['result', 'flags'])
    .where('org_id', '=', ctx.orgId)
    .where('draft_version_id', '=', input.draft_version_id)
    .where('check_key', '=', input.check)
    .executeTakeFirst();
  const flags: StoredFlag[] = z.array(storedFlagShape).parse(row?.flags ?? []) as StoredFlag[];
  const flag = flags.find(({ id }) => id === input.flag_id);
  if (row === undefined || flag === undefined) throw refuse.notFound('flag');
  const { caller } = ctx;
  if (row.result !== 'warn' && row.result !== 'fail')
    throw refused(input.check, 'This check is not finished, or its flags were accepted already.');
  const why = acceptRefused({
    flag,
    caller: { kind: caller.kind, role: 'role' in caller ? caller.role : null },
    reason: input.reason,
  });
  if (why !== null) throw refused(input.check, why);
  const isLast = allAccepted(
    flags.map((one) => (one.id === flag.id ? { ...one, accepted: {} as never } : one)),
  );
  return {
    what:
      `The flag "${flag.text}" of the check ${checkName(input.check)} would be accepted, with your reason shown on the approval.` +
      `${isLast ? '' : ' Its other flags stay.'} This version then never leaves under a standing approval: it waits for a person's yes.`,
  };
}

/** Answers the id of the draft. */
export async function overrideFlag(ctx: WriteContext, input: OverrideInput): Promise<string> {
  const draft = await findDraft(ctx, await draftOfVersion(ctx, input.draft_version_id), true);
  newestOnly(draft, input.draft_version_id);
  const found = await ctx.trx
    .selectFrom('guardrail_checks')
    .select('flags')
    .where('org_id', '=', ctx.orgId)
    .where('draft_version_id', '=', input.draft_version_id)
    .where('check_key', '=', input.check)
    .forUpdate()
    .executeTakeFirst();
  if (
    !z
      .array(z.object({ id: z.string() }))
      .parse(found?.flags ?? [])
      .some(({ id }) => id === input.flag_id)
  )
    throw refuse.notFound('flag');
  recorded(ctx, draft);
  const accepted = await ctx.guardrails.acceptFlag(ctx.port, input);
  if (accepted.refused !== null) throw refused(input.check, accepted.refused);
  if (accepted.draft_ready) await offerByHand(actOf(ctx.port), draft.id);
  ctx.audit({
    reason: input.reason,
    details: { check: input.check, flag_id: input.flag_id, draft_ready: accepted.draft_ready },
  });
  return draft.id;
}

export async function discardDraft(ctx: WriteContext, draft: DraftView): Promise<void> {
  if (draft.state === 'sent') throw refuse.state('sent', 'It went out, and stays on record.', 'draft.get');
  if (draft.state === 'discarded') throw refuse.state('discarded', 'It was dropped already.');
  await assertNotLeaving(ctx, draft.id);
  recorded(ctx, draft);
  const withdrawn = await cancelAbout(
    actOf(ctx.port),
    { draft_id: draft.id },
    { reason: 'Its draft was discarded' },
  );
  await ctx.transition({ table: 'drafts', id: draft.id, to: 'discarded' });
  // A text that was measured against this one has nothing to be near to any more (23 section 9).
  await ctx.guardrails.sheetChanged(ctx.port, {
    record: { kind: 'draft', id: draft.id },
    product_id: draft.product_id,
  });
  ctx.audit({ details: { was: draft.state, requests_withdrawn: withdrawn.length } });
}

/** What the sender holds at this moment, or sent in part, cannot be taken back. */
async function assertNotLeaving(ctx: ReadContext, draftId: string): Promise<void> {
  const leaving = await ctx.trx
    .selectFrom('approvals')
    .innerJoin('draft_versions', (join) =>
      join
        .onRef('draft_versions.id', '=', 'approvals.draft_version_id')
        .onRef('draft_versions.org_id', '=', 'approvals.org_id'),
    )
    .select('approvals.id')
    .where('approvals.org_id', '=', ctx.orgId)
    .where('draft_versions.draft_id', '=', draftId)
    .where('approvals.state', 'in', ['pending', 'approved'])
    .where((eb) => eb.or([eb('approvals.sending_since', 'is not', null), eb('approvals.sends_done', '>', 0)]))
    .limit(1)
    .executeTakeFirst();
  if (leaving !== undefined)
    throw refuse.state('sending', 'It is leaving at this moment and cannot be stopped.', 'approval.get');
}
