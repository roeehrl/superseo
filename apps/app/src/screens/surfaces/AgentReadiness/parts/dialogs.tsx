/** Dialogs for AgentReadiness: adding an install path and starting a coding-agent trial. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Field, Input, Select, Textarea } from '@superseo/ui';
import { Asking, type InstallKind, installKindWords } from './shared.tsx';

const { useForm } = screenHooks('AgentReadiness');

const installKinds: readonly InstallKind[] = [
  'homebrew_tap',
  'homebrew_core',
  'scoop_bucket',
  'scoop_main',
  'winget',
  'npm',
  'pypi',
  'crates',
  'github_release',
  'docker',
];

const trialAgentOptions = [
  { value: 'claude-code', label: 'agentReadiness.trials.agent_claude_code' },
  { value: 'codex', label: 'agentReadiness.trials.agent_codex' },
  { value: 'cursor', label: 'agentReadiness.trials.agent_cursor' },
] as const;

export function AddInstallPathDialog({
  productId,
  onClose,
  onDone,
}: {
  productId: string;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('source.install_save', {
    initial: {
      product_id: productId,
      kind: 'homebrew_tap',
      name: '',
      install_line: '',
      check_command: '',
    },
    onDone: () => {
      onDone(t('agentReadiness.paths.added'));
      onClose();
    },
  });
  const kind = form.field('kind');
  const name = form.field('name');
  const line = form.field('install_line');
  const check = form.field('check_command');

  return (
    <Asking
      title={t('agentReadiness.paths.add')}
      closeLabel={t('agentReadiness.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('agentReadiness.cancel')} onPress={onClose} anchor="cancel-path" />
          <ActButton form={form} label={t('agentReadiness.paths.add_submit')} kind="ink" anchor="save-path" />
        </>
      }
    >
      <Field label={t('agentReadiness.paths.kind')} error={kind.error}>
        <Select
          value={kind.value ?? 'homebrew_tap'}
          onChange={(next) => kind.onChange(next as InstallKind)}
          options={installKinds.map((one) => ({ value: one, label: t(installKindWords[one]) }))}
          closeLabel={t('agentReadiness.close')}
          anchor="path-kind"
        />
      </Field>
      <Field label={t('agentReadiness.paths.name')} error={name.error}>
        <Input value={name.value ?? ''} onChange={name.onChange} anchor="path-name" />
      </Field>
      <Field label={t('agentReadiness.paths.line')} error={line.error}>
        <Input value={line.value ?? ''} onChange={line.onChange} anchor="path-line" />
      </Field>
      <Field label={t('agentReadiness.paths.check')} error={check.error}>
        <Input value={check.value ?? ''} onChange={check.onChange} anchor="path-check" />
      </Field>
    </Asking>
  );
}

export function StartTrialDialog({
  productId,
  onClose,
  onDone,
}: {
  productId: string;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('source.trial_start', {
    initial: {
      product_id: productId,
      agent: 'claude-code',
      kind: 'install',
    },
    onDone: () => {
      onDone(t('agentReadiness.run_test_started'));
      onClose();
    },
  });
  const agent = form.field('agent');
  const kind = form.field('kind');
  const check = form.field('check_command');
  const task = form.field('task');

  return (
    <Asking
      title={t('agentReadiness.run_test')}
      closeLabel={t('agentReadiness.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('agentReadiness.cancel')} onPress={onClose} anchor="cancel-trial" />
          <ActButton
            form={form}
            label={t('agentReadiness.run_test_submit')}
            kind="ink"
            anchor="submit-trial"
          />
        </>
      }
    >
      <Field label={t('agentReadiness.trials.agent_key')} error={agent.error}>
        <Select
          value={agent.value ?? 'claude-code'}
          onChange={(next) => agent.onChange(next)}
          options={trialAgentOptions.map((one) => ({ value: one.value, label: t(one.label) }))}
          closeLabel={t('agentReadiness.close')}
          anchor="trial-agent"
        />
      </Field>
      <Field label={t('agentReadiness.trials.kind')} error={kind.error}>
        <Select
          value={kind.value ?? 'install'}
          onChange={(next) => {
            const nextKind = next === 'pick' ? 'pick' : 'install';
            form.set({
              kind: nextKind,
              ...(nextKind === 'pick' ? { check_command: undefined } : { task: undefined }),
            });
          }}
          options={[
            { value: 'install', label: t('agentReadiness.trials.kind_install') },
            { value: 'pick', label: t('agentReadiness.trials.kind_pick') },
          ]}
          closeLabel={t('agentReadiness.close')}
          anchor="trial-kind"
        />
      </Field>
      {kind.value === 'pick' ? (
        <Field label={t('agentReadiness.trials.task_field')} error={task.error}>
          <Textarea
            value={task.value ?? ''}
            onChange={(next) => task.onChange(next.trim() === '' ? undefined : next)}
            rows={2}
            anchor="trial-task"
          />
        </Field>
      ) : (
        <Field
          label={t('agentReadiness.trials.check_command')}
          hint={t('agentReadiness.trials.check_command_hint')}
          error={check.error}
        >
          <Input
            value={check.value ?? ''}
            onChange={(next) => check.onChange(next.trim() === '' ? undefined : next)}
            anchor="trial-check"
          />
        </Field>
      )}
    </Asking>
  );
}
