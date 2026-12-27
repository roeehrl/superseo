/** Start a new run modal using run.start. Chapter 18b section 2.2. */
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { ActAnswer } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Note, Select, Stack, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { agentTypeWords } from './shared.ts';

const { useForm, useGo } = screenHooks('Runs');

type AgentChoice = (typeof agentTypeKeys)[number];

export function StartRunModal({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  const go = useGo();
  useHold('dialog', true);
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const [briefText, setBriefText] = useState<string>('');
  const [modeText, setModeText] = useState<string>('');
  const [budgetUsd, setBudgetUsd] = useState<string>('');
  const [briefError, setBriefError] = useState<string | null>(null);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  useHold('dirty', briefError !== null || budgetError !== null);

  const form = useForm('run.start', {
    initial: { agent_type: 'analyst' },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });

  const agentTypeField = form.field('agent_type');
  const productField = form.field('product_id');
  const briefField = form.field('brief');
  const modeField = form.field('mode');
  const budgetField = form.field('budget_micros');

  const handleBriefChange = (value: string) => {
    setBriefText(value);
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setBriefError(null);
      briefField.onChange(undefined);
      return;
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        setBriefError(null);
        briefField.onChange(parsed);
      } catch {
        setBriefError(t('runs.start.invalid_brief_json'));
        briefField.onChange(undefined);
      }
      return;
    }
    setBriefError(null);
    briefField.onChange({ note: trimmed });
  };

  const handleModeChange = (value: string) => {
    setModeText(value);
    const trimmed = value.trim();
    modeField.onChange(trimmed === '' ? undefined : trimmed);
  };

  const handleBudgetChange = (value: string) => {
    setBudgetUsd(value);
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setBudgetError(null);
      budgetField.onChange(undefined);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setBudgetError(t('runs.start.invalid_budget'));
      budgetField.onChange(undefined);
      return;
    }
    setBudgetError(null);
    budgetField.onChange(Math.round(parsed * 1_000_000));
  };

  const submit = () => {
    if (briefError !== null || budgetError !== null) return;
    void form.submit();
  };

  return (
    <Modal
      open
      title={t('runs.start.title')}
      closeLabel={t('runs.start.close')}
      onClose={onClose}
      anchor="start-run-modal"
      footer={
        <>
          <Button label={t('runs.start.close')} onPress={onClose} />
          <Button
            label={t('runs.start.submit')}
            kind="primary"
            busy={form.act.isBusy}
            disabled={form.act.whyNot !== null}
            reason={form.act.whyNot ?? undefined}
            call={{
              operation: 'run.start',
              input: form.shown,
            }}
            anchor="start-run-submit"
            onPress={submit}
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={form.act} label={t('runs.start.submit')} />
        {form.stray.length > 0 ? <Note state="foul" title={form.stray.join(' · ')} /> : null}
        <Field label={t('runs.start.agent_type')} error={agentTypeField.error}>
          <Select
            label={t('runs.start.agent_type')}
            value={agentTypeField.value ?? 'analyst'}
            onChange={(value) => agentTypeField.onChange(value as AgentChoice)}
            options={agentTypeKeys.map((key) => ({ value: key, label: t(agentTypeWords[key]) }))}
            closeLabel={t('runs.start.close')}
            anchor="start-agent-type"
          />
        </Field>
        <Field label={t('runs.start.product')} error={productField.error}>
          <Select
            label={t('runs.start.product')}
            value={productField.value ?? 'none'}
            onChange={(value) => productField.onChange(value === 'none' ? undefined : value)}
            options={[
              { value: 'none', label: t('runs.start.product_none') },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            closeLabel={t('runs.start.close')}
            anchor="start-product"
          />
        </Field>
        <Field
          label={t('runs.start.brief')}
          note={t('runs.start.brief_note')}
          error={briefError ?? briefField.error}
        >
          <Textarea
            label={t('runs.start.brief')}
            value={briefText}
            onChange={handleBriefChange}
            anchor="start-brief"
          />
        </Field>
        <Field label={t('runs.start.mode')} error={modeField.error}>
          <Input
            label={t('runs.start.mode')}
            value={modeText}
            onChange={handleModeChange}
            anchor="start-mode"
          />
        </Field>
        <Field label={t('runs.start.budget')} error={budgetError ?? budgetField.error}>
          <Input
            label={t('runs.start.budget')}
            value={budgetUsd}
            onChange={handleBudgetChange}
            anchor="start-budget"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
