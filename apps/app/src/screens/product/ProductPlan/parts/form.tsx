/** Proposing an item of one's own, and changing one that is there. Both have the same fields. */

import { ActButton } from '@superseo/screens/answer';
import type { InputOf } from '@superseo/screens/define';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote, type FieldProps } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { Checkbox, Cols, Field, Input, Select } from '@superseo/ui';
import { Asking, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import { confidenceWords, type FullItem, refresh, surfaces, surfaceWords } from './plan.ts';

const { useForm } = screenHooks('ProductPlan');

type Shared = Pick<
  InputOf<'main', 'plan.item_revise'>,
  | 'title'
  | 'detail'
  | 'surface'
  | 'reasoning'
  | 'confidence'
  | 'expected_effect'
  | 'risk'
  | 'how_we_will_know'
  | 'effort_minutes'
  | 'is_weekly'
  | 'lead_time_days'
  | 'cost_cents'
  | 'runs_how'
>;

/** A form over either operation, as far as the fields go that they share. */
interface SharedForm {
  field<Name extends keyof Shared>(name: Name): FieldProps<Shared[Name]>;
}

const wholeOf = (text: string): number | undefined =>
  /^\d{1,7}$/.test(text.trim()) ? Number(text) : undefined;

function Whole({
  field,
  label,
  hint,
  unit,
  empty,
  anchor,
}: {
  field: { value: number | null | undefined; onChange: (value: number) => void; error: string | undefined };
  label: string;
  hint?: string;
  unit?: string;
  /** What an emptied field says to the operation. */
  empty: () => void;
  anchor: string;
}) {
  return (
    <Field label={label} hint={hint} error={field.error}>
      <Input
        type="number"
        value={field.value == null ? '' : String(field.value)}
        onChange={(text) => {
          const value = wholeOf(text);
          if (text.trim() === '') empty();
          else if (value !== undefined) field.onChange(value);
        }}
        {...(unit === undefined ? {} : { unit })}
        anchor={anchor}
      />
    </Field>
  );
}

function Fields({ form }: { form: SharedForm }) {
  const { t } = useWords();
  const { words } = useEngine();
  const surface = form.field('surface');
  const confidence = form.field('confidence');
  const effort = form.field('effort_minutes');
  const weekly = form.field('is_weekly');
  const lead = form.field('lead_time_days');
  const cost = form.field('cost_cents');
  const runs = form.field('runs_how');
  return (
    <>
      <WordsInput
        field={form.field('title')}
        label={t('productPlan.form.title')}
        maxLength={300}
        anchor="field-title"
      />
      <WordsInput
        field={form.field('detail')}
        label={t('productPlan.form.detail')}
        rows={3}
        maxLength={4000}
        anchor="field-detail"
      />
      <WordsInput
        field={form.field('reasoning')}
        label={t('productPlan.form.reasoning')}
        rows={3}
        maxLength={4000}
        anchor="field-reasoning"
      />
      <Cols min={200} gap={12}>
        <Field label={t('productPlan.form.surface')} error={surface.error}>
          <Select
            value={surface.value ?? null}
            onChange={surface.onChange}
            closeLabel={words('answer.close')}
            options={surfaces.map((value) => ({ value, label: t(surfaceWords[value]) }))}
            anchor="field-surface"
          />
        </Field>
        <Field label={t('productPlan.form.confidence')} error={confidence.error}>
          <Select
            value={confidence.value ?? null}
            onChange={confidence.onChange}
            closeLabel={words('answer.close')}
            options={(['low', 'medium', 'high'] as const).map((value) => ({
              value,
              label: t(confidenceWords[value]),
            }))}
            anchor="field-confidence"
          />
        </Field>
        <Field label={t('productPlan.form.runs')} error={runs.error}>
          <Select
            value={runs.value ?? 'approved'}
            onChange={(value) => runs.onChange(value === 'approved' ? null : value)}
            closeLabel={words('answer.close')}
            options={[
              { value: 'approved', label: t('productPlan.form.runs_approved') },
              { value: 'yes_each', label: t('productPlan.form.runs_yes') },
              { value: 'by_hand', label: t('productPlan.form.runs_hand') },
            ]}
            anchor="field-runs"
          />
        </Field>
      </Cols>
      <Cols min={160} gap={12}>
        <Whole
          field={effort}
          empty={() => effort.onChange(0)}
          label={t('productPlan.form.effort')}
          unit={t('productPlan.form.minutes')}
          anchor="field-effort"
        />
        <Whole
          field={lead}
          empty={() => lead.onChange(null)}
          label={t('productPlan.form.lead')}
          unit={t('productPlan.form.days')}
          anchor="field-lead"
        />
        <Whole
          field={cost}
          empty={() => cost.onChange(null)}
          label={t('productPlan.form.cost')}
          unit={t('productPlan.form.cents')}
          anchor="field-cost"
        />
      </Cols>
      <Checkbox
        label={t('productPlan.form.weekly')}
        checked={weekly.value ?? false}
        onChange={weekly.onChange}
        anchor="field-weekly"
      />
      <WordsInput
        field={form.field('expected_effect')}
        label={t('productPlan.form.effect')}
        rows={2}
        maxLength={4000}
        anchor="field-effect"
      />
      <WordsInput
        field={form.field('risk')}
        label={t('productPlan.form.risk')}
        rows={2}
        maxLength={4000}
        anchor="field-risk"
      />
      <WordsInput
        field={form.field('how_we_will_know')}
        label={t('productPlan.form.know')}
        rows={2}
        maxLength={4000}
        anchor="field-know"
      />
    </>
  );
}

export function Propose({
  product,
  onClose,
  thenOpen,
}: {
  product: Product;
  onClose: () => void;
  thenOpen: (item: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('plan.item_propose', {
    initial: {
      product_id: product.id,
      title: '',
      detail: '',
      reasoning: '',
      surface: 'search',
      confidence: 'medium',
    },
    refresh,
    thenGo: ({ id }) => thenOpen(id),
  });
  return (
    <Asking
      title={t('productPlan.form.propose')}
      about={t('productPlan.form.propose_about')}
      size="large"
      onClose={onClose}
      anchor="propose-item"
      footer={
        <ActButton form={form} label={t('productPlan.form.propose')} kind="ink" anchor="propose-item-act" />
      }
    >
      <Fields form={form} />
    </Asking>
  );
}

export function Revise({
  item,
  onClose,
  onDone,
}: {
  item: FullItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useWords();
  const runs_how: 'yes_each' | 'by_hand' | null =
    item.runs.how === 'yes_each' || item.runs.how === 'by_hand' ? item.runs.how : null;
  const source = {
    title: item.title,
    detail: item.detail,
    reasoning: item.reasoning,
    surface: item.surface,
    confidence: item.confidence,
    expected_effect: item.expected_effect,
    risk: item.risk,
    how_we_will_know: item.how_we_will_know,
    effort_minutes: item.effort_minutes,
    is_weekly: item.is_weekly,
    lead_time_days: item.lead_time_days,
    cost_cents: item.cost_cents,
    runs_how,
  };
  const form = useForm('plan.item_revise', {
    initial: { item_id: item.id, ...source },
    source,
    refresh,
    onDone,
  });
  return (
    <Asking
      title={t('productPlan.form.revise')}
      about={t('productPlan.form.revise_about')}
      size="large"
      onClose={onClose}
      anchor="revise-item"
      footer={
        <ActButton
          form={form}
          label={t('productPlan.form.save')}
          kind="ink"
          anchor="revise-item-act"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('productPlan.form.nothing_changed')}
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          title: t('productPlan.form.title'),
          detail: t('productPlan.form.detail'),
          reasoning: t('productPlan.form.reasoning'),
          surface: t('productPlan.form.surface'),
          confidence: t('productPlan.form.confidence'),
          expected_effect: t('productPlan.form.effect'),
          risk: t('productPlan.form.risk'),
          how_we_will_know: t('productPlan.form.know'),
          effort_minutes: t('productPlan.form.effort'),
          is_weekly: t('productPlan.form.weekly'),
          lead_time_days: t('productPlan.form.lead'),
          cost_cents: t('productPlan.form.cost'),
          runs_how: t('productPlan.form.runs'),
        }}
      />
      <Fields form={form} />
    </Asking>
  );
}
