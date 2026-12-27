/**
 * Proposing a standing approval for requests like one: its fields, for each page that offers it. The page gives its
 * own words and its own form.
 */
import { ActButton } from '@superseo/screens/answer';
import type { DataOf, InputOf } from '@superseo/screens/define';
import type { Form } from '@superseo/screens/form';
import { Cols, Field, Input, Stack, Textarea } from '@superseo/ui';
import { useEffect, useRef } from 'react';

type Listed = DataOf<'main', 'approval.list'>['items'][number];
type ProposeForm = Form<InputOf<'main', 'standing.propose'>, DataOf<'main', 'standing.propose'>>;

/** The kinds whose scope is the kind of text and the campaign, which a request names. */
const fromRequest = ['post_api', 'reply_api', 'browser_post'] as const;
type KindFromRequest = (typeof fromRequest)[number];
const isFromRequest = (kind: string | null): kind is KindFromRequest =>
  (fromRequest as readonly (string | null)[]).includes(kind);

/** What the request itself says of the scope. Null: its kind needs more than that, or never goes by itself. */
export function proposalOf(request: Listed) {
  const { standing_kind: kind, product_id, text_kind, route, waits, proposed_standing } = request;
  const { venue_id, account_id, campaign_id } = request;
  if (proposed_standing !== null || waits?.because !== 'no_standing') return null;
  if (!isFromRequest(kind) || product_id === null || text_kind === null) return null;
  if (route !== 'api' && route !== 'browser') return null;
  return {
    product_id,
    kind,
    route,
    venue_id,
    account_id,
    scope: { text_kinds: [text_kind], campaign_id },
    caps: { per_day: null, per_week: null },
    reason: '',
  };
}
export type Proposal = NonNullable<ReturnType<typeof proposalOf>>;

/** Opens what was made, once the form has let go of its edits: before that, leaving asks whether to lose them. */
export function useMade(form: ProposeForm, open: (standing: string) => void): void {
  const { now } = form.act;
  const made = now.state === 'ok' && !form.isDirty ? now.data.standing_approval.id : null;
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (made === null || opened.current === made) return;
    opened.current = made;
    open(made);
  });
}

const wholeNumber = (text: string): number | null => (/^\d{1,6}$/.test(text.trim()) ? Number(text) : null);

export interface ProposeWords {
  readonly day: string;
  readonly week: string;
  readonly money: string;
  readonly money_about: string;
  readonly reason: string;
  readonly propose: string;
  readonly incomplete: string;
}

export function ProposeFields({ form, words }: { form: ProposeForm; words: ProposeWords }) {
  const caps = form.field('caps');
  const budget = form.field('budget_cents');
  const reason = form.field('reason');
  const setCap = (change: { per_day?: number | null; per_week?: number | null }) =>
    caps.onChange({ ...caps.value, ...change });
  const hasCap = caps.value?.per_day != null || caps.value?.per_week != null;
  const isReady = hasCap && budget.value !== undefined && (reason.value ?? '').trim().length >= 3;
  return (
    <Stack gap={12}>
      <Cols min={160}>
        <Field label={words.day} error={caps.error}>
          <Input
            type="number"
            value={caps.value?.per_day?.toString() ?? ''}
            onChange={(text) => setCap({ per_day: wholeNumber(text) })}
            anchor="cap-day"
          />
        </Field>
        <Field label={words.week}>
          <Input
            type="number"
            value={caps.value?.per_week?.toString() ?? ''}
            onChange={(text) => setCap({ per_week: wholeNumber(text) })}
            anchor="cap-week"
          />
        </Field>
        <Field label={words.money} hint={words.money_about} error={budget.error}>
          <Input
            type="number"
            value={budget.value === undefined ? '' : String(budget.value / 100)}
            onChange={(text) => {
              const dollars = wholeNumber(text);
              budget.onChange(dollars === null ? undefined : dollars * 100);
            }}
            anchor="standing-budget"
          />
        </Field>
      </Cols>
      <Field label={words.reason} error={reason.error}>
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={2}
          maxLength={1000}
          anchor="standing-reason"
        />
      </Field>
      <ActButton
        form={form}
        label={words.propose}
        kind="ink"
        anchor="propose-standing"
        disabled={!isReady}
        reason={isReady ? undefined : words.incomplete}
      />
    </Stack>
  );
}
