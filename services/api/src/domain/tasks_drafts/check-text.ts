/** "Check my text": what code finds in a text that is stored nowhere. Chapter 23 section 2, 18a section 8.5. */
import { guardrailChecks, guardrailFlag } from '@superseo/api-contract/manifest/guardrails';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/draft';
import { SubjectMissing } from '@superseo/guardrails';
import type { ReadContext } from '../../context.ts';
import { findDraft } from './drafts.ts';
import { findTask } from './tasks.ts';

export type CheckInput = InputOf<(typeof contracts)['operations']['draft.check']>;

export async function checkText(ctx: ReadContext, input: CheckInput) {
  if ((input.body ?? '').trim() === '' && Object.keys(input.fields ?? {}).length === 0)
    throw refuse.invalid('body', 'Give the text, or a value for each field of the place.');
  const draft = input.draft_id === undefined ? null : await findDraft(ctx, input.draft_id);
  const taskId = input.task_id ?? draft?.task_id ?? null;
  const task = taskId === null ? null : await findTask(ctx, taskId);
  const product_id = draft?.product_id ?? task?.product_id ?? input.product_id ?? ctx.productId;
  const venue_id = input.venue_id ?? draft?.venue_id ?? task?.venue_id;
  if (product_id === null || product_id === undefined)
    throw refuse.invalid('product_id', 'Say which product it is for, or name its draft or its task.');
  if (input.product_id !== undefined && input.product_id !== product_id)
    throw refuse.invalid('product_id', 'The draft or the task is of another product.');
  if (venue_id === null || venue_id === undefined)
    throw refuse.invalid('venue_id', 'Say which place it is for, or name its draft or its task.');
  const isElsewhere = draft !== null && venue_id !== draft.venue_id;

  const results = await ctx.guardrails
    .dryRun(ctx.port, {
      product_id,
      venue_id,
      draft_id: draft?.id ?? null,
      task_id: taskId,
      campaign_id: draft?.campaign_id ?? task?.campaign_id ?? null,
      // An account belongs to a place, so it does not go along to another.
      account_id: isElsewhere ? null : (draft?.account_id ?? task?.account_id ?? null),
      mailbox_id: isElsewhere ? null : (draft?.mailbox_id ?? null),
      mail_thread_id: draft?.mail_thread_id ?? null,
      lead_person_id: draft?.lead_person_id ?? null,
      route: isElsewhere ? null : (draft?.route ?? task?.route ?? null),
      text_kind: draft?.text_kind ?? null,
      answers_url: draft?.answers_url ?? task?.opportunity_url ?? null,
      title: input.title ?? draft?.title ?? '',
      body: input.body ?? null,
      fields: input.fields ?? null,
      language: input.language ?? draft?.language ?? task?.language ?? null,
    })
    .catch((error: unknown) => {
      if (error instanceof SubjectMissing) throw refuse.notFound(error.record);
      throw error;
    });
  return {
    passes: results.every(({ state }) => state === 'pass' || state === 'warn'),
    problems: results.flatMap(({ check, flags }) =>
      flags.map(({ flag, words, text, can_override }) => ({
        check,
        id: null,
        flag,
        words,
        rule: null,
        reason: text,
        // Of each flag its own: a check that fails on one may only warn of another.
        level: guardrailFlag(flag).result,
        can_override,
        accepted: null,
      })),
    ),
    checks: guardrailChecks.flatMap(({ key, number, name, dry_run }) => {
      const result = results.find(({ check }) => check === key);
      if (result === undefined) return [];
      return [
        {
          check: key,
          number,
          name,
          state: result.state,
          why: result.not_run_reason,
          coverage: dry_run === 'code_part' ? ('code_part' as const) : ('all' as const),
        },
      ];
    }),
  };
}
