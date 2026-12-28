/** New or edit campaign dialog using `campaign.save`. Chapter 18a section 9.4. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { Field, Select } from '@superseo/ui';
import { Asking, WordsInput } from '../../ProductOverview/parts/shared.tsx';
import { type CampaignFull, refresh } from './campaign.ts';

const { useForm } = screenHooks('Campaign');

export function CampaignForm({
  product,
  campaign,
  onClose,
  onSaved,
}: {
  product: Product;
  campaign: CampaignFull | null;
  onClose: () => void;
  onSaved: (id: string, says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const isNew = campaign === null;
  const source =
    campaign === null
      ? undefined
      : {
          name: campaign.name,
          kind: campaign.kind,
          brief: campaign.brief,
          goal: campaign.goal ?? null,
          language: campaign.language ?? null,
        };
  const form = useForm('campaign.save', {
    initial:
      campaign === null
        ? {
            product_id: product.id,
            name: '',
            kind: 'ongoing' as const,
            brief: '',
          }
        : {
            campaign_id: campaign.id,
            ...source,
          },
    ...(source === undefined ? {} : { source }),
    refresh,
    thenGo: (saved) =>
      onSaved(saved.id, t(isNew ? 'campaign.act.created' : 'campaign.act.saved', { name: saved.name })),
  });

  const name = form.field('name');
  const shortName = form.field('short_name');
  const kind = form.field('kind');
  const brief = form.field('brief');
  const goal = form.field('goal');
  const language = form.field('language');
  const isReady = (name.value ?? '').trim() !== '' && (isNew || form.isDirty);

  return (
    <Asking
      title={t(isNew ? 'campaign.form.new_title' : 'campaign.form.edit_title')}
      about={t(isNew ? 'campaign.form.new_about' : 'campaign.form.edit_about')}
      size="large"
      onClose={onClose}
      anchor="campaign-form"
      footer={
        <ActButton
          form={form}
          label={t(isNew ? 'campaign.act.create' : 'campaign.act.save')}
          kind="ink"
          anchor="save-campaign-act"
          disabled={!isReady}
          reason={
            isReady
              ? undefined
              : t(
                  (name.value ?? '').trim() === ''
                    ? 'campaign.form.needs_name'
                    : 'campaign.form.nothing_changed',
                )
          }
        />
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          name: t('campaign.form.name'),
          kind: t('campaign.form.kind'),
          brief: t('campaign.form.brief'),
          goal: t('campaign.form.goal'),
          language: t('campaign.form.language'),
        }}
      />
      <WordsInput field={name} label={t('campaign.form.name')} maxLength={200} anchor="field-campaign-name" />
      {isNew ? (
        <WordsInput
          field={{
            ...shortName,
            onChange: (value) => shortName.onChange(value.trim() === '' ? undefined : value),
          }}
          label={t('campaign.form.short_name')}
          hint={t('campaign.form.short_name_hint')}
          maxLength={60}
          anchor="field-campaign-short-name"
        />
      ) : null}
      <Field label={t('campaign.form.kind')} error={kind.error}>
        <Select
          value={kind.value ?? 'ongoing'}
          onChange={(value) => kind.onChange(value)}
          closeLabel={words('answer.close')}
          options={[
            { value: 'ongoing', label: t('campaign.kind_ongoing') },
            { value: 'launch', label: t('campaign.kind_launch') },
          ]}
          anchor="field-campaign-kind"
        />
      </Field>
      <WordsInput
        field={brief}
        label={t('campaign.form.brief')}
        hint={t('campaign.form.brief_hint')}
        rows={3}
        maxLength={20_000}
        anchor="field-campaign-brief"
      />
      <WordsInput
        field={{
          value: goal.value ?? '',
          onChange: (value) => goal.onChange(value.trim() === '' ? null : value),
          error: goal.error,
        }}
        label={t('campaign.form.goal')}
        hint={t('campaign.form.goal_hint')}
        maxLength={1000}
        anchor="field-campaign-goal"
      />
      <WordsInput
        field={{
          value: language.value ?? '',
          onChange: (value) => language.onChange(value.trim() === '' ? null : value),
          error: language.error,
        }}
        label={t('campaign.form.language')}
        hint={t('campaign.form.language_hint')}
        maxLength={20}
        anchor="field-campaign-language"
      />
    </Asking>
  );
}
