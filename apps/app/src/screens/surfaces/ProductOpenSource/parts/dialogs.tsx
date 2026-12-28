/** Shared helpers and dialogs for ProductOpenSource. Chapter 18a section 10.7. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import { Button, Empty, Field, Input, Modal, PageHead, Row, Select, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

const { useForm } = screenHooks('ProductOpenSource');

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

export const taskStateWords = {
  scheduled: 'productOpenSource.task_state.scheduled',
  preparing: 'productOpenSource.task_state.preparing',
  needs_person: 'productOpenSource.task_state.needs_person',
  held: 'productOpenSource.task_state.held',
  sending: 'productOpenSource.task_state.sending',
  done: 'productOpenSource.task_state.done',
  skipped: 'productOpenSource.task_state.skipped',
  not_posted: 'productOpenSource.task_state.not_posted',
  cancelled: 'productOpenSource.task_state.cancelled',
} as const;

export const listingStateWords = {
  absent: 'productOpenSource.listing_state.absent',
  submitted: 'productOpenSource.listing_state.submitted',
  listed: 'productOpenSource.listing_state.listed',
  rejected: 'productOpenSource.listing_state.rejected',
  out_of_date: 'productOpenSource.listing_state.out_of_date',
} as const;

export const installStateWords = {
  live: 'productOpenSource.install_state.live',
  planned: 'productOpenSource.install_state.planned',
  gate_not_met: 'productOpenSource.install_state.gate_not_met',
  broken: 'productOpenSource.install_state.broken',
} as const;

export function lookupOf<const MapType extends Record<string, string>>(
  map: MapType,
  key: string,
): MapType[keyof MapType] | undefined {
  return Object.hasOwn(map, key) ? map[key as keyof MapType] : undefined;
}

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

export function ReleaseDraftDialog({
  drafts,
  onClose,
}: {
  drafts: readonly DraftRow[];
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const form = useForm('source.release_draft_save', {
    initial: {
      draft_id: drafts[0]?.id ?? '',
      tag: '',
      name: '',
      target: '',
    },
    onDone: onClose,
  });

  const draftId = form.field('draft_id');
  const tag = form.field('tag');
  const name = form.field('name');
  const target = form.field('target');
  const draftIdVal = draftId.value ?? '';
  const tagVal = tag.value ?? '';
  const nameVal = name.value ?? '';
  const targetVal = target.value ?? '';

  return (
    <Modal
      open
      title={t('productOpenSource.release.notes_action')}
      closeLabel={t('productOpenSource.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            draft_id: t('productOpenSource.release.draft'),
            tag: t('productOpenSource.release.tag'),
            name: t('productOpenSource.release.name'),
            target: t('productOpenSource.release.target'),
          }}
        />
        {drafts.length === 0 ? (
          <Text size="small" tone="dim">
            {t('productOpenSource.release.missing_draft')}
          </Text>
        ) : (
          <Field label={t('productOpenSource.release.draft')} error={draftId.error}>
            <Select
              value={draftIdVal}
              onChange={draftId.onChange}
              options={drafts.map((d) => ({ value: d.id, label: d.title || d.id }))}
              closeLabel={t('productOpenSource.action.close')}
              anchor="release-draft-id"
            />
          </Field>
        )}
        <Field label={t('productOpenSource.release.tag')} error={tag.error}>
          <Input value={tagVal} onChange={tag.onChange} anchor="release-tag" />
        </Field>
        <Field label={t('productOpenSource.release.name')} error={name.error}>
          <Input value={nameVal} onChange={name.onChange} anchor="release-name" />
        </Field>
        <Field label={t('productOpenSource.release.target')} error={target.error}>
          <Input value={targetVal} onChange={target.onChange} anchor="release-target" />
        </Field>
        <ActAnswer
          act={form.act}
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
            act={form.act}
            input={{
              draft_id: draftIdVal,
              tag: tagVal.trim(),
              ...(nameVal.trim() === '' ? {} : { name: nameVal.trim() }),
              ...(targetVal.trim() === '' ? {} : { target: targetVal.trim() }),
            }}
            label={t('productOpenSource.action.save_release')}
            kind="ink"
            disabled={draftIdVal === '' || tagVal.trim() === ''}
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

interface IssueRowDraft {
  readonly key: number;
  readonly number: string;
  readonly add: string;
  readonly remove: string;
}

export function LabelsDialog({ task, onClose }: { task: TaskRow; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const [rows, setRows] = useState<readonly IssueRowDraft[]>([{ key: 1, number: '', add: '', remove: '' }]);
  const [nextKey, setNextKey] = useState(2);

  const form = useForm('source.label_set', {
    initial: { task_id: task.id, issues: [] },
    refresh: ['task.list'],
    onDone: onClose,
  });

  const syncForm = (nextRows: readonly IssueRowDraft[]) => {
    setRows(nextRows);
    const parsed = nextRows
      .filter((row) => {
        const n = Number(row.number);
        return row.number.trim() !== '' && Number.isInteger(n) && n >= 1;
      })
      .map((row) => ({
        number: Number(row.number),
        add: parseList(row.add),
        remove: parseList(row.remove),
      }));
    form.set({ issues: parsed });
  };

  const parsedIssues = rows.map((row) => {
    const trimmed = row.number.trim();
    const num = Number(trimmed);
    const validNum = trimmed !== '' && Number.isInteger(num) && num >= 1;
    const add = parseList(row.add);
    const remove = parseList(row.remove);
    return { row, num, validNum, add, remove };
  });

  const allValid =
    parsedIssues.length > 0 &&
    parsedIssues.every((entry) => entry.validNum && (entry.add.length > 0 || entry.remove.length > 0));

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
        <Text size="small" tone="dim">
          {t('productOpenSource.issues.labels_hint')}
        </Text>
        {parsedIssues.map(({ row, validNum }, idx) => (
          <Stack key={row.key} gap={8}>
            <Field
              label={t('productOpenSource.issues.labels_number')}
              error={
                row.number.trim() !== '' && !validNum
                  ? t('productOpenSource.issues.labels_error_number')
                  : undefined
              }
            >
              <Input
                value={row.number}
                onChange={(next) =>
                  syncForm(rows.map((r) => (r.key === row.key ? { ...r, number: next } : r)))
                }
                anchor={idx === 0 ? 'labels-issue-number' : `labels-issue-number-${idx}`}
              />
            </Field>
            <Field label={t('productOpenSource.issues.labels_add')}>
              <Input
                value={row.add}
                onChange={(next) => syncForm(rows.map((r) => (r.key === row.key ? { ...r, add: next } : r)))}
                anchor={idx === 0 ? 'labels-add' : `labels-add-${idx}`}
              />
            </Field>
            <Field label={t('productOpenSource.issues.labels_remove')}>
              <Input
                value={row.remove}
                onChange={(next) =>
                  syncForm(rows.map((r) => (r.key === row.key ? { ...r, remove: next } : r)))
                }
                anchor={idx === 0 ? 'labels-remove' : `labels-remove-${idx}`}
              />
            </Field>
            {rows.length > 1 ? (
              <Row justify="end">
                <Button
                  label={t('productOpenSource.issues.labels_remove_issue')}
                  size="small"
                  kind="ghost"
                  onPress={() => syncForm(rows.filter((r) => r.key !== row.key))}
                  anchor={`labels-remove-issue-${idx}`}
                />
              </Row>
            ) : null}
          </Stack>
        ))}
        <Row>
          <Button
            label={t('productOpenSource.issues.labels_add_issue')}
            size="small"
            kind="ghost"
            onPress={() => {
              syncForm([...rows, { key: nextKey, number: '', add: '', remove: '' }]);
              setNextKey((k) => k + 1);
            }}
            anchor="labels-add-issue"
          />
        </Row>
        <ActAnswer
          act={form.act}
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
            act={form.act}
            input={{
              task_id: task.id,
              issues: parsedIssues.map((entry) => ({
                number: entry.num,
                add: entry.add,
                remove: entry.remove,
              })),
            }}
            label={t('productOpenSource.action.set_labels')}
            kind="ink"
            disabled={!allValid}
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
  const form = useForm('source.install_save', {
    initial: {
      product_id: productId,
      kind: 'homebrew_tap',
      name: '',
      install_line: '',
      check_command: '',
    },
    refresh: ['source.install_list'],
    onDone: onClose,
  });

  const kind = form.field('kind');
  const name = form.field('name');
  const line = form.field('install_line');
  const check = form.field('check_command');
  const kindVal = (kind.value ?? 'homebrew_tap') as InstallKind;
  const nameVal = name.value ?? '';
  const lineVal = line.value ?? '';
  const checkVal = check.value ?? '';

  return (
    <Modal
      open
      title={t('productOpenSource.install.title')}
      closeLabel={t('productOpenSource.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            kind: t('productOpenSource.install.kind'),
            name: t('productOpenSource.install.name'),
            install_line: t('productOpenSource.install.line'),
            check_command: t('productOpenSource.install.check'),
          }}
        />
        <Field label={t('productOpenSource.install.kind')} error={kind.error}>
          <Select
            value={kindVal}
            onChange={(next) => kind.onChange(next as InstallKind)}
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
        <Field label={t('productOpenSource.install.name')} error={name.error}>
          <Input value={nameVal} onChange={name.onChange} anchor="install-name" />
        </Field>
        <Field label={t('productOpenSource.install.line')} error={line.error}>
          <Input value={lineVal} onChange={line.onChange} anchor="install-line" />
        </Field>
        <Field label={t('productOpenSource.install.check')} error={check.error}>
          <Input value={checkVal} onChange={check.onChange} anchor="install-check" />
        </Field>
        <ActAnswer
          act={form.act}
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
            act={form.act}
            input={{
              product_id: productId,
              kind: kindVal,
              name: nameVal.trim(),
              ...(lineVal.trim() === '' ? {} : { install_line: lineVal.trim() }),
              ...(checkVal.trim() === '' ? {} : { check_command: checkVal.trim() }),
            }}
            label={t('productOpenSource.action.save_install')}
            kind="ink"
            disabled={nameVal.trim() === ''}
            anchor="install-submit"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
