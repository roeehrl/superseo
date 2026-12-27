/** Dialogs for AgentReadiness: adding an install path and starting a coding-agent trial. */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Field, Input, Select, Textarea } from '@superseo/ui';
import { Asking } from './shared.tsx';

const { useForm } = screenHooks('AgentReadiness');

type InstallKind = DataOf<'main', 'source.install_list'>['items'][number]['kind'];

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

const installKindWords = {
  homebrew_tap: 'agentReadiness.paths.kind_homebrew_tap',
  homebrew_core: 'agentReadiness.paths.kind_homebrew_core',
  scoop_bucket: 'agentReadiness.paths.kind_scoop_bucket',
  scoop_main: 'agentReadiness.paths.kind_scoop_main',
  winget: 'agentReadiness.paths.kind_winget',
  npm: 'agentReadiness.paths.kind_npm',
  pypi: 'agentReadiness.paths.kind_pypi',
  crates: 'agentReadiness.paths.kind_crates',
  github_release: 'agentReadiness.paths.kind_github_release',
  docker: 'agentReadiness.paths.kind_docker',
} as const;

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
      check_command: '',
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
        <Input value={agent.value ?? ''} onChange={agent.onChange} anchor="trial-agent" />
      </Field>
      <Field label={t('agentReadiness.trials.kind')} error={kind.error}>
        <Select
          value={kind.value ?? 'install'}
          onChange={(next) => kind.onChange(next === 'pick' ? 'pick' : 'install')}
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
          <Textarea value={task.value ?? ''} onChange={task.onChange} rows={2} anchor="trial-task" />
        </Field>
      ) : (
        <Field label={t('agentReadiness.trials.check_command')} error={check.error}>
          <Input value={check.value ?? ''} onChange={check.onChange} anchor="trial-check" />
        </Field>
      )}
    </Asking>
  );
}
