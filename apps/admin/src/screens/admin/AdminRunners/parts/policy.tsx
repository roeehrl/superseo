/** Rules for every runner (`runner.policy_get` and `runner.policy_set`). */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Card, Col, Field, Input, Text } from '@superseo/ui';
import { type RunnerPolicy, refreshPolicy } from './runners.ts';

const { useRead, useForm } = screenHooks('AdminRunners');

function PolicyForm({ policy }: { policy: RunnerPolicy }) {
  const { t, format } = useWords();
  const sourceFields = {
    oldest_release: policy.oldest_release,
    most_releases_behind: policy.most_releases_behind,
    most_days_behind: policy.most_days_behind,
    early_days: policy.early_days,
    offline_after_seconds: policy.offline_after_seconds,
    cloud_after_minutes: policy.cloud_after_minutes,
    pass_seconds: policy.pass_seconds,
  };
  const form = useForm('runner.policy_set', {
    initial: sourceFields,
    source: sourceFields,
    sourceBy: policy.changed?.by ?? undefined,
    refresh: refreshPolicy,
  });

  const oldest = form.field('oldest_release');
  const behind = form.field('most_releases_behind');
  const daysBehind = form.field('most_days_behind');
  const earlyDays = form.field('early_days');
  const offlineAfter = form.field('offline_after_seconds');
  const cloudAfter = form.field('cloud_after_minutes');
  const passSeconds = form.field('pass_seconds');
  const reason = form.field('reason');

  const setInt = (raw: string, onChange: (value: number | undefined) => void) => {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) onChange(Number(trimmed));
    else onChange(Number.NaN);
  };

  const numbers = [
    behind.value,
    daysBehind.value,
    earlyDays.value,
    offlineAfter.value,
    cloudAfter.value,
    passSeconds.value,
  ];
  const hasBad = numbers.some((n) => n === undefined || !Number.isInteger(n));

  return (
    <Col gap={12}>
      <ChangedNote
        changed={form.changed}
        labels={{
          oldest_release: t('adminRunners.policy.oldest'),
          most_releases_behind: t('adminRunners.policy.behind'),
          most_days_behind: t('adminRunners.policy.days_behind'),
          early_days: t('adminRunners.policy.early_days'),
          offline_after_seconds: t('adminRunners.policy.offline_after'),
          cloud_after_minutes: t('adminRunners.policy.cloud_after'),
          pass_seconds: t('adminRunners.policy.pass_seconds'),
        }}
      />
      <Text size="small" tone="dim">
        {policy.changed === null
          ? t('adminRunners.policy.default')
          : t('adminRunners.policy.changed', {
              at: format.dateTime(policy.changed.at),
              by: policy.changed.by ?? '',
            })}
      </Text>
      <Field
        label={t('adminRunners.policy.oldest')}
        hint={t('adminRunners.policy.oldest_none')}
        error={oldest.error}
      >
        <Input
          value={oldest.value ?? ''}
          onChange={(v) => oldest.onChange(v.trim() === '' ? null : v.trim())}
          mono
          anchor="policy-oldest"
        />
      </Field>
      <Field label={t('adminRunners.policy.behind')} error={behind.error}>
        <Input
          value={behind.value === undefined || Number.isNaN(behind.value) ? '' : String(behind.value)}
          onChange={(v) => setInt(v, behind.onChange)}
          type="number"
          anchor="policy-behind"
        />
      </Field>
      <Field label={t('adminRunners.policy.days_behind')} error={daysBehind.error}>
        <Input
          value={
            daysBehind.value === undefined || Number.isNaN(daysBehind.value) ? '' : String(daysBehind.value)
          }
          onChange={(v) => setInt(v, daysBehind.onChange)}
          type="number"
          anchor="policy-days-behind"
        />
      </Field>
      <Field label={t('adminRunners.policy.early_days')} error={earlyDays.error}>
        <Input
          value={
            earlyDays.value === undefined || Number.isNaN(earlyDays.value) ? '' : String(earlyDays.value)
          }
          onChange={(v) => setInt(v, earlyDays.onChange)}
          type="number"
          anchor="policy-early-days"
        />
      </Field>
      <Field label={t('adminRunners.policy.offline_after')} error={offlineAfter.error}>
        <Input
          value={
            offlineAfter.value === undefined || Number.isNaN(offlineAfter.value)
              ? ''
              : String(offlineAfter.value)
          }
          onChange={(v) => setInt(v, offlineAfter.onChange)}
          type="number"
          anchor="policy-offline-after"
        />
      </Field>
      <Field label={t('adminRunners.policy.cloud_after')} error={cloudAfter.error}>
        <Input
          value={
            cloudAfter.value === undefined || Number.isNaN(cloudAfter.value) ? '' : String(cloudAfter.value)
          }
          onChange={(v) => setInt(v, cloudAfter.onChange)}
          type="number"
          anchor="policy-cloud-after"
        />
      </Field>
      <Field label={t('adminRunners.policy.pass_seconds')} error={passSeconds.error}>
        <Input
          value={
            passSeconds.value === undefined || Number.isNaN(passSeconds.value)
              ? ''
              : String(passSeconds.value)
          }
          onChange={(v) => setInt(v, passSeconds.onChange)}
          type="number"
          anchor="policy-pass-seconds"
        />
      </Field>
      <Field label={t('adminRunners.policy.reason')} error={reason.error}>
        <Input
          value={reason.value ?? ''}
          onChange={(v) => reason.onChange(v === '' ? undefined : v)}
          anchor="policy-reason"
        />
      </Field>
      <ActButton
        form={form}
        label={t('adminRunners.policy.save')}
        done={t('adminRunners.policy.saved')}
        kind="danger"
        anchor="policy-save"
        disabled={hasBad}
        reason={hasBad ? t('adminRunners.policy.bad') : undefined}
      />
    </Col>
  );
}

export function PolicyCard() {
  const { t } = useWords();
  const read = useRead('runner.policy_get', {}, { events: [] });
  return (
    <Card title={t('adminRunners.policy.title')} level={2} anchor="runner-policy">
      <Reading read={read}>{(policy) => <PolicyForm policy={policy} />}</Reading>
    </Card>
  );
}
