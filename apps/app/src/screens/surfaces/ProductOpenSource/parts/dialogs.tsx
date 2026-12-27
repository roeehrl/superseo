/** Shared helpers and dialogs for ProductOpenSource. Chapter 18a section 10.7. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { type Product, useProducts } from '@superseo/screens/shell';
import { Button, Empty, Field, Input, Modal, PageHead, Row, Select, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

const { useAct } = screenHooks('ProductOpenSource');

export type DraftRow = DataOf<'main', 'draft.list'>['items'][number];
export type TaskRow = DataOf<'main', 'task.list'>['items'][number];
export type InstallKind = NonNullable<DataOf<'main', 'source.install_list'>['items'][number]['kind']>;

export const resultWords = {
  pass: 'productOpenSource.health.result.pass',
  fail: 'productOpenSource.health.result.fail',
  warn: 'productOpenSource.health.result.warn',
  not_applicable: 'productOpenSource.health.result.not_applicable',
  could_not_check: 'productOpenSource.health.result.could_not_check',
} as const;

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
  const products = useProducts();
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

export function ReleaseDraftDialog({
  drafts,
  onClose,
}: {
  drafts: readonly DraftRow[];
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const [draftId, setDraftId] = useState(drafts[0]?.id ?? '');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const save = useAct('source.release_draft_save', { onDone: onClose });

  return (
    <Modal
      open
      title={t('productOpenSource.release.notes_action')}
      closeLabel={t('productOpenSource.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        {drafts.length === 0 ? (
          <Text size="small" tone="dim">
            {t('productOpenSource.release.missing_draft')}
          </Text>
        ) : (
          <Field label={t('productOpenSource.release.draft')}>
            <Select
              value={draftId}
              onChange={setDraftId}
              options={drafts.map((d) => ({ value: d.id, label: d.title || d.id }))}
              closeLabel={t('productOpenSource.action.close')}
              anchor="release-draft-id"
            />
          </Field>
        )}
        <Field label={t('productOpenSource.release.tag')}>
          <Input value={tag} onChange={setTag} anchor="release-tag" />
        </Field>
        <Field label={t('productOpenSource.release.name')}>
          <Input value={name} onChange={setName} anchor="release-name" />
        </Field>
        <Field label={t('productOpenSource.release.target')}>
          <Input value={target} onChange={setTarget} anchor="release-target" />
        </Field>
        <ActAnswer
          act={save}
          label={t('productOpenSource.action.save_release')}
          done={t('productOpenSource.release.saved')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productOpenSource.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="release-cancel"
          />
          <ActButton
            act={save}
            input={{
              draft_id: draftId,
              tag: tag.trim(),
              ...(name.trim() === '' ? {} : { name: name.trim() }),
              ...(target.trim() === '' ? {} : { target: target.trim() }),
            }}
            label={t('productOpenSource.action.save_release')}
            kind="ink"
            disabled={draftId === '' || tag.trim() === ''}
            anchor="release-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

const parseList = (raw: string) =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');

export function LabelsDialog({ task, onClose }: { task: TaskRow; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const [issueNumber, setIssueNumber] = useState('1');
  const [addRaw, setAddRaw] = useState('good first issue');
  const [removeRaw, setRemoveRaw] = useState('');
  const setLabels = useAct('source.label_set', {
    refresh: ['task.list'],
    onDone: onClose,
  });

  const num = Number(issueNumber);
  const valid = Number.isInteger(num) && num >= 1;

  return (
    <Modal
      open
      title={t('productOpenSource.issues.labels_title')}
      closeLabel={t('productOpenSource.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Text size="small" weight={600}>
          {task.title}
        </Text>
        <Field label={t('productOpenSource.issues.labels_number')}>
          <Input value={issueNumber} onChange={setIssueNumber} anchor="labels-issue-number" />
        </Field>
        <Field label={t('productOpenSource.issues.labels_add')}>
          <Input value={addRaw} onChange={setAddRaw} anchor="labels-add" />
        </Field>
        <Field label={t('productOpenSource.issues.labels_remove')}>
          <Input value={removeRaw} onChange={setRemoveRaw} anchor="labels-remove" />
        </Field>
        <ActAnswer
          act={setLabels}
          label={t('productOpenSource.action.set_labels')}
          done={t('productOpenSource.issues.labels_saved')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productOpenSource.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="labels-cancel"
          />
          <ActButton
            act={setLabels}
            input={{
              task_id: task.id,
              issues: [{ number: valid ? num : 1, add: parseList(addRaw), remove: parseList(removeRaw) }],
            }}
            label={t('productOpenSource.action.set_labels')}
            kind="ink"
            disabled={!valid}
            anchor="labels-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function InstallPathDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const [kind, setKind] = useState<InstallKind>('homebrew_tap');
  const [name, setName] = useState('');
  const [line, setLine] = useState('');
  const [check, setCheck] = useState('');

  const save = useAct('source.install_save', {
    refresh: ['source.install_list'],
    onDone: onClose,
  });

  return (
    <Modal
      open
      title={t('productOpenSource.install.title')}
      closeLabel={t('productOpenSource.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productOpenSource.install.kind')}>
          <Select
            value={kind}
            onChange={(next) => setKind(next as InstallKind)}
            options={[
              { value: 'homebrew_tap', label: t('productOpenSource.install_kind.homebrew_tap') },
              { value: 'homebrew_core', label: t('productOpenSource.install_kind.homebrew_core') },
              { value: 'scoop_bucket', label: t('productOpenSource.install_kind.scoop_bucket') },
              { value: 'scoop_main', label: t('productOpenSource.install_kind.scoop_main') },
              { value: 'winget', label: t('productOpenSource.install_kind.winget') },
              { value: 'npm', label: t('productOpenSource.install_kind.npm') },
              { value: 'pypi', label: t('productOpenSource.install_kind.pypi') },
              { value: 'crates', label: t('productOpenSource.install_kind.crates') },
              { value: 'github_release', label: t('productOpenSource.install_kind.github_release') },
              { value: 'docker', label: t('productOpenSource.install_kind.docker') },
            ]}
            closeLabel={t('productOpenSource.action.close')}
            anchor="install-kind"
          />
        </Field>
        <Field label={t('productOpenSource.install.name')}>
          <Input value={name} onChange={setName} anchor="install-name" />
        </Field>
        <Field label={t('productOpenSource.install.line')}>
          <Input value={line} onChange={setLine} anchor="install-line" />
        </Field>
        <Field label={t('productOpenSource.install.check')}>
          <Input value={check} onChange={setCheck} anchor="install-check" />
        </Field>
        <ActAnswer
          act={save}
          label={t('productOpenSource.action.save_install')}
          done={t('productOpenSource.install.saved')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productOpenSource.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="install-cancel"
          />
          <ActButton
            act={save}
            input={{
              product_id: productId,
              kind,
              name: name.trim(),
              ...(line.trim() === '' ? {} : { install_line: line.trim() }),
              ...(check.trim() === '' ? {} : { check_command: check.trim() }),
            }}
            label={t('productOpenSource.action.save_install')}
            kind="ink"
            disabled={name.trim() === ''}
            anchor="install-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
