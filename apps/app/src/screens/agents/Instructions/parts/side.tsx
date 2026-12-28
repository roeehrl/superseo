/** Saved cases, draft summary, and observability level cards for Instructions. Chapter 18b section 2.4. */
import { type ModelTaskKey, modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type DraftSummary,
  observabilityLevelWords,
  observabilitySubjectWords,
  type SavedCase,
  type SettingsData,
} from './shared.ts';

const { useAct, useForm, useGo } = screenHooks('Instructions');

type ReadLike<Data> = Parameters<typeof Reading<Data>>[0]['read'];
type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

const allModelTaskKeys: readonly ModelTaskKey[] = modelTasks.map((entry) => entry.key);

export function SavedCasesCard({
  read,
  tasks,
  neededCases,
}: {
  read: ListReadLike<DataOf<'main', 'instruction.case_list'>>;
  tasks: readonly { task: string; cases: number; is_enough: boolean }[];
  neededCases: number;
}) {
  const { t } = useWords();
  const remove = useAct('instruction.case_remove', {
    refresh: ['instruction.case_list', 'instruction.version_list'],
  });

  const [editingCase, setEditingCase] = useState<SavedCase | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);

  const defaultTask: ModelTaskKey =
    allModelTaskKeys.find((k) => k === tasks[0]?.task) ?? allModelTaskKeys[0] ?? 'drafter.write';

  const blankInitial = () => ({
    task: defaultTask,
    name: '',
    inputs: {
      job: '',
      reference: [] as { name: string; text: string }[],
      outside: [] as { source: string }[],
    },
    expected: { answer: null as string | null, checks: [] as never[], rubric: null as string | null },
  });

  const form = useForm('instruction.case_save', {
    record: editingCase?.id ?? 'new',
    initial: editingCase
      ? {
          case_id: editingCase.id,
          task: editingCase.task,
          name: editingCase.name,
          inputs: {
            job: editingCase.inputs.job,
            reference: editingCase.inputs.reference,
            outside: editingCase.inputs.outside.map(({ source }) => ({ source })),
          },
          expected: editingCase.expected,
        }
      : blankInitial(),
    refresh: ['instruction.case_list', 'instruction.version_list'],
    onDone: (data) => {
      setSavedName(data.name);
      setEditingCase(null);
      form.set(blankInitial());
    },
  });

  const taskField = form.field('task');
  const nameField = form.field('name');
  const inputsField = form.field('inputs');
  const expectedField = form.field('expected');

  const taskValue: ModelTaskKey = taskField.value ?? defaultTask;
  const nameValue = nameField.value ?? '';
  const inputsValue = inputsField.value ?? { job: '', reference: [], outside: [] };
  const referenceList = inputsValue.reference ?? [];
  const outsideList = inputsValue.outside ?? [];
  const expectedValue = expectedField.value ?? { answer: null, checks: [], rubric: null };

  const taskOptions = [...new Set([...allModelTaskKeys, ...tasks.map((x) => x.task)])];

  const loadForEdit = (c: SavedCase) => {
    setSavedName(null);
    setEditingCase(c);
  };

  const cancelEdit = () => {
    setEditingCase(null);
    form.set(blankInitial());
  };

  return (
    <Card
      level={2}
      title={t('instructions.cases.title')}
      note={t('instructions.cases.sub', { needed: neededCases })}
    >
      <Stack gap={16}>
        {tasks.length === 0 ? null : (
          <Row wrap gap={8}>
            {tasks.map((tk) => (
              <Chip key={tk.task} state={tk.is_enough ? 'sea' : 'watch'}>
                {t('instructions.cases.task_count', {
                  task: tk.task,
                  count: tk.cases,
                  needed: neededCases,
                })}
              </Chip>
            ))}
          </Row>
        )}

        <ListReading
          read={read}
          empty={<Empty>{t('instructions.cases.empty', { needed: neededCases })}</Empty>}
        >
          {(cases) => (
            <Stack gap={8}>
              <List label={t('instructions.cases.title')}>
                {cases.map((c) => (
                  <ListRow
                    key={c.id}
                    title={c.name}
                    anchor={`case-${c.id}`}
                    meta={
                      <Text size="small" tone="dim">
                        {`${c.task} · ${c.inputs.job.slice(0, 80)}`}
                      </Text>
                    }
                    trail={
                      <Row wrap gap={4}>
                        <Button
                          label={t('instructions.cases.edit')}
                          name={t('instructions.cases.edit_named', { name: c.name })}
                          size="small"
                          kind="ghost"
                          anchor={`case-edit-${c.id}`}
                          onPress={() => loadForEdit(c)}
                        />
                        <ActButton
                          act={remove}
                          input={{ case_id: c.id }}
                          label={t('instructions.cases.remove_label')}
                          name={t('instructions.cases.remove', { name: c.name })}
                          size="small"
                          kind="ghost"
                          anchor={`case-remove-${c.id}`}
                          elsewhere
                        />
                      </Row>
                    }
                  />
                ))}
              </List>
              <ActAnswer
                act={remove}
                label={t('instructions.cases.remove_label')}
                done={t('instructions.cases.removed')}
              />
            </Stack>
          )}
        </ListReading>

        <Stack gap={12}>
          <Row wrap gap={8}>
            <Text size="small" weight={600}>
              {editingCase ? t('instructions.cases.edit_title') : t('instructions.cases.new_title')}
            </Text>
            {editingCase ? (
              <Button
                label={t('instructions.cases.cancel_edit')}
                size="small"
                kind="ghost"
                anchor="case-cancel-edit"
                onPress={cancelEdit}
              />
            ) : null}
          </Row>
          <Row wrap gap={12}>
            <Select
              label={t('instructions.cases.field.task')}
              value={taskValue}
              onChange={(next) => {
                setSavedName(null);
                taskField.onChange(next as ModelTaskKey);
              }}
              closeLabel={t('instructions.picker.close')}
              options={taskOptions.map((tk) => ({ value: tk, label: tk }))}
              anchor="case-task"
            />
            <Field label={t('instructions.cases.field.name')} error={nameField.error}>
              <Input
                value={nameValue}
                onChange={(next) => {
                  setSavedName(null);
                  nameField.onChange(next);
                }}
                placeholder={t('instructions.cases.field.name_placeholder')}
                anchor="case-name"
              />
            </Field>
          </Row>
          <Field label={t('instructions.cases.field.job')} error={inputsField.error}>
            <Textarea
              value={inputsValue.job}
              onChange={(next) => {
                setSavedName(null);
                inputsField.onChange({ ...inputsValue, job: next });
              }}
              anchor="case-job"
            />
          </Field>
          <Field label={t('instructions.cases.field.answer')} error={expectedField.error}>
            <Textarea
              value={expectedValue.answer ?? ''}
              onChange={(next) => {
                setSavedName(null);
                expectedField.onChange({
                  ...expectedValue,
                  answer: next.trim() === '' ? null : next,
                });
              }}
              anchor="case-answer"
            />
          </Field>
          <Field label={t('instructions.cases.field.rubric')}>
            <Input
              value={expectedValue.rubric ?? ''}
              onChange={(next) => {
                setSavedName(null);
                expectedField.onChange({
                  ...expectedValue,
                  rubric: next.trim() === '' ? null : next,
                });
              }}
              anchor="case-rubric"
            />
          </Field>
          {referenceList.length > 0 ? (
            <Text size="small" tone="dim">
              {t('instructions.cases.field.reference_kept', { count: referenceList.length })}
            </Text>
          ) : null}
          {outsideList.length > 0 ? (
            <Text size="small" tone="dim">
              {t('instructions.cases.field.outside_kept', { count: outsideList.length })}
            </Text>
          ) : null}
          <ActButton
            form={form}
            label={t('instructions.cases.save')}
            kind="ink"
            disabled={nameValue.trim().length === 0 || inputsValue.job.trim().length === 0}
            anchor="case-save"
            done={savedName !== null ? t('instructions.cases.saved', { name: savedName }) : undefined}
          />
        </Stack>
      </Stack>
    </Card>
  );
}

export function RoleSummaryCard({ read }: { read: ReadLike<DraftSummary> }) {
  const { t, format } = useWords();
  return (
    <Card level={2} title={t('instructions.summary.title')} note={t('instructions.summary.sub')}>
      <Reading read={read}>
        {(summary) =>
          summary.drafts === 0 ? (
            <Empty>{t('instructions.summary.empty')}</Empty>
          ) : (
            <Stack gap={12}>
              <Row wrap gap={12}>
                <Text size="small">{`${t('instructions.summary.drafts')}: ${format.number(summary.drafts)}`}</Text>
                <Text size="small">{`${t('instructions.summary.standing')}: ${format.number(summary.released_under_standing)}`}</Text>
                <Text size="small">{`${t('instructions.summary.approved')}: ${format.number(summary.approved_as_written)}`}</Text>
                <Text size="small">{`${t('instructions.summary.edited')}: ${format.number(summary.edited)}`}</Text>
                <Text size="small">{`${t('instructions.summary.sent_back')}: ${format.number(summary.sent_back)}`}</Text>
              </Row>
              <Text size="small" tone="dim">
                {t('instructions.summary.second_reader', {
                  stopped: format.number(summary.second_reader.stopped),
                  read: format.number(summary.second_reader.read),
                })}
              </Text>
              <List label={t('instructions.summary.checks_title')}>
                {summary.checks.map((c) => (
                  <ListRow
                    key={c.key}
                    title={t('instructions.summary.check_row', { number: c.number, name: c.name })}
                    trail={
                      <Text size="small" tone={c.stopped > 0 ? 'ink' : 'dim'}>
                        {t('instructions.summary.check_stopped', { count: c.stopped })}
                      </Text>
                    }
                  />
                ))}
              </List>
            </Stack>
          )
        }
      </Reading>
    </Card>
  );
}

export function LevelSubjectsCard({ read }: { read: ReadLike<SettingsData> }) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('instructions.level.title')}
      actions={
        <Button
          label={t('instructions.level.open_settings')}
          size="small"
          kind="ghost"
          href={go.to('Settings', {})}
        />
      }
    >
      <Reading read={read}>
        {(settings) => (
          <List label={t('instructions.level.title')}>
            {settings.level.subjects.map((sub) => (
              <ListRow
                key={sub.subject}
                title={t(observabilitySubjectWords[sub.subject])}
                meta={
                  <Text size="small" tone="dim">
                    {t('instructions.level.ceiling', { level: t(observabilityLevelWords[sub.ceiling]) })}
                  </Text>
                }
                trail={
                  <Chip state={sub.in_force === 'full' ? 'sea' : 'plain'}>
                    {t('instructions.level.in_force', { level: t(observabilityLevelWords[sub.in_force]) })}
                  </Chip>
                }
              />
            ))}
          </List>
        )}
      </Reading>
    </Card>
  );
}
