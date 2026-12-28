/** Local helpers for AgentReadiness. */
import { Reading } from '@superseo/screens/answer';
import { type DataOf, useHold } from '@superseo/screens/define';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import { Announce, Button, Empty, Modal, type ModalProps, Note, PageHead, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export type InstallKind = DataOf<'main', 'source.install_list'>['items'][number]['kind'];
export type InstallState = DataOf<'main', 'source.install_list'>['items'][number]['state'];
export type Trial = DataOf<'main', 'source.trial_list'>['items'][number];
export type TrialState = Trial['state'];
export type TrialResult = NonNullable<Trial['result']>;
export type TrialKind = Trial['kind'];
export type PullRequestState = DataOf<'main', 'source.pull_request_list'>['items'][number]['state'];

export const installKindWords = {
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
} as const satisfies Record<InstallKind, string>;

export const installStateWords = {
  live: 'agentReadiness.paths.state_live',
  planned: 'agentReadiness.paths.state_planned',
  gate_not_met: 'agentReadiness.paths.state_gate_not_met',
  broken: 'agentReadiness.paths.state_broken',
} as const satisfies Record<InstallState, string>;

export const trialStateWords = {
  queued: 'agentReadiness.trials.state_queued',
  running: 'agentReadiness.trials.state_running',
  finished: 'agentReadiness.trials.state_finished',
  failed: 'agentReadiness.trials.state_failed',
} as const satisfies Record<TrialState, string>;

export const trialResultWords = {
  succeeded: 'agentReadiness.trials.result_succeeded',
  stopped: 'agentReadiness.trials.result_stopped',
  picked: 'agentReadiness.trials.result_picked',
  named_not_picked: 'agentReadiness.trials.result_named_not_picked',
  built_own: 'agentReadiness.trials.result_built_own',
  picked_other: 'agentReadiness.trials.result_picked_other',
} as const satisfies Record<TrialResult, string>;

export const trialKindWords = {
  install: 'agentReadiness.trials.kind_install',
  pick: 'agentReadiness.trials.kind_pick',
} as const satisfies Record<TrialKind, string>;

export const prStateWords = {
  opening: 'agentReadiness.prs.state_opening',
  refused: 'agentReadiness.prs.state_refused',
  open: 'agentReadiness.prs.state_open',
  merged: 'agentReadiness.prs.state_merged',
  closed: 'agentReadiness.prs.state_closed',
} as const satisfies Record<PullRequestState, string>;

export function OfProduct({
  address,
  title,
  gone,
  children,
}: {
  address: string;
  title: string;
  gone: { says: string; action: string; href: string };
  children: (product: Product) => ReactNode;
}) {
  const products = useAllProducts();
  const product = products.data?.items.find(({ key }) => key === address);
  if (product !== undefined) return children(product);
  return (
    <Stack gap={24}>
      <PageHead title={title} />
      <Reading read={products}>
        {() => (
          <Empty
            icon="box"
            anchor="no-product"
            action={<Button label={gone.action} href={gone.href} anchor="all-products" />}
          >
            {gone.says}
          </Empty>
        )}
      </Reading>
    </Stack>
  );
}

export function Asking({
  about,
  closeLabel,
  children,
  ...dialog
}: Omit<ModalProps, 'open'> & { about?: string | undefined }) {
  useHold('dialog', true);
  return (
    <Modal open closeLabel={closeLabel} {...dialog}>
      <Stack gap={12}>
        {about === undefined ? null : (
          <Text size="small" tone="dim">
            {about}
          </Text>
        )}
        {children}
      </Stack>
    </Modal>
  );
}

export function useTold(): readonly [ReactNode, (says: string) => void] {
  const [says, setSays] = useState<string | null>(null);
  return [
    <Announce key="told">
      {says === null ? null : <Note state="fair" icon="check" title={says} anchor="told" />}
    </Announce>,
    setSays,
  ];
}
