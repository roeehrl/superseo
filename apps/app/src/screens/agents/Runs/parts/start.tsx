/** Start a new run modal using run.start. Chapter 18b section 2.2. */
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { ActAnswer } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Note, Select, Stack, Textarea } from '@superseo/ui';
import { useState } from 'react';

const { useForm, useGo } = screenHooks('Runs');

type AgentChoice = (typeof agentTypeKeys)[number];

export function StartRunModal({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  const go = useGo();
  useHold('dialog', true);
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const [agentType, setAgentType] = useState<AgentChoice>('analyst');
  const [productId, setProductId] = useState<string>('none');
  const [briefText, setBriefText] = useState<string>('');
  const [mode, setMode] = useState<string>('');
  const [budgetUsd, setBudgetUsd] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const form = useForm('run.start', {
    initial: { agent_type: agentType },
    thenGo: (data) => {
      go('RunDetail', { run: data.run_id });
    },
  });

  const submit = () => {
    let brief: unknown;
    const trimmedBrief = briefText.trim();
    if (trimmedBrief.length > 0) {
      if (trimmedBrief.startsWith('{') || trimmedBrief.startsWith('[')) {
        try {
          brief = JSON.parse(trimmedBrief);
        } catch {
          brief = { note: trimmedBrief };
        }
      } else {
        brief = { note: trimmedBrief };
      }
    }

    let budgetMicros: number | undefined;
    if (budgetUsd.trim().length > 0) {
      const parsed = Number(budgetUsd.trim());
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError(t('runs.start.invalid_budget'));
        return;
      }
      budgetMicros = Math.round(parsed * 1_000_000);
    }

    setError(null);
    form.set({
      agent_type: agentType,
      ...(productId === 'none' ? {} : { product_id: productId }),
      ...(brief === undefined ? {} : { brief }),
      ...(mode.trim() === '' ? {} : { mode: mode.trim() }),
      ...(budgetMicros === undefined ? {} : { budget_micros: budgetMicros }),
    });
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
              input: {
                agent_type: agentType,
                ...(productId === 'none' ? {} : { product_id: productId }),
              },
            }}
            anchor="start-run-submit"
            onPress={submit}
          />
        </>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={form.act} label={t('runs.start.submit')} />
        <Field label={t('runs.start.agent_type')}>
          <Select
            label={t('runs.start.agent_type')}
            value={agentType}
            onChange={(value) => {
              const next = value as AgentChoice;
              setAgentType(next);
              form.set({ agent_type: next });
            }}
            options={agentTypeKeys.map((key) => ({ value: key, label: key }))}
            closeLabel={t('runs.start.close')}
            anchor="start-agent-type"
          />
        </Field>
        <Field label={t('runs.start.product')}>
          <Select
            label={t('runs.start.product')}
            value={productId}
            onChange={(value) => {
              setProductId(value);
              form.set({ ...(value === 'none' ? {} : { product_id: value }) });
            }}
            options={[
              { value: 'none', label: t('runs.start.product_none') },
              ...products.map((p) => ({ value: p.id, label: p.name })),
            ]}
            closeLabel={t('runs.start.close')}
            anchor="start-product"
          />
        </Field>
        <Field label={t('runs.start.brief')} note={t('runs.start.brief_note')}>
          <Textarea
            label={t('runs.start.brief')}
            value={briefText}
            onChange={setBriefText}
            anchor="start-brief"
          />
        </Field>
        <Field label={t('runs.start.mode')}>
          <Input label={t('runs.start.mode')} value={mode} onChange={setMode} anchor="start-mode" />
        </Field>
        <Field label={t('runs.start.budget')}>
          <Input
            label={t('runs.start.budget')}
            value={budgetUsd}
            onChange={setBudgetUsd}
            anchor="start-budget"
          />
        </Field>
        {error === null ? null : <Note state="foul" title={error} />}
      </Stack>
    </Modal>
  );
}
