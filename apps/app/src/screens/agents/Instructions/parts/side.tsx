/** Saved cases, draft summary, and observability level cards for Instructions. Chapter 18b section 2.4. */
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
import type { DraftSummary, SettingsData } from './shared.ts';

const { useAct, useGo } = screenHooks('Instructions');

type ReadLike<Data> = Parameters<typeof Reading<Data>>[0]['read'];
type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

const commonTasks = ['drafter.write', 'drafter.brief', 'reviewer.check', 'guard.claims'] as const;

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
  const save = useAct('instruction.case_save', {
    refresh: ['instruction.case_list', 'instruction.version_list'],
  });
  const remove = useAct('instruction.case_remove', {
    refresh: ['instruction.case_list', 'instruction.version_list'],
  });

  const [task, setTask] = useState<string>(tasks[0]?.task ?? commonTasks[0]);
  const [name, setName] = useState('');
  const [job, setJob] = useState('');
  const [answer, setAnswer] = useState('');
  const [rubric, setRubric] = useState('');

  const taskOptions = [...new Set([...commonTasks, ...tasks.map((x) => x.task)])];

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
          <Text size="small" weight={600}>
            {t('instructions.cases.new_title')}
          </Text>
          <Row wrap gap={12}>
            <Select
              label={t('instructions.cases.field.task')}
              value={task}
              onChange={setTask}
              closeLabel={t('instructions.picker.close')}
              options={taskOptions.map((tk) => ({ value: tk, label: tk }))}
              anchor="case-task"
            />
            <Field label={t('instructions.cases.field.name')}>
              <Input
                value={name}
                onChange={setName}
                placeholder={t('instructions.cases.field.name_placeholder')}
                anchor="case-name"
              />
            </Field>
          </Row>
          <Field label={t('instructions.cases.field.job')}>
            <Textarea value={job} onChange={setJob} anchor="case-job" />
          </Field>
          <Field label={t('instructions.cases.field.answer')}>
            <Textarea value={answer} onChange={setAnswer} anchor="case-answer" />
          </Field>
          <Field label={t('instructions.cases.field.rubric')}>
            <Input value={rubric} onChange={setRubric} anchor="case-rubric" />
          </Field>
          <ActButton
            act={save}
            input={{
              task: task as (typeof commonTasks)[number],
              name: name.trim(),
              inputs: { job: job.trim(), reference: [], outside: [] },
              expected: {
                answer: answer.trim() === '' ? null : answer.trim(),
                checks: [],
                rubric: rubric.trim() === '' ? null : rubric.trim(),
              },
            }}
            label={t('instructions.cases.save')}
            kind="ink"
            disabled={name.trim().length === 0 || job.trim().length === 0}
            anchor="case-save"
            done={
              save.now.state === 'ok'
                ? t('instructions.cases.saved', { name: save.now.data.name })
                : undefined
            }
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
                title={sub.subject}
                meta={
                  <Text size="small" tone="dim">
                    {t('instructions.level.ceiling', { level: sub.ceiling })}
                  </Text>
                }
                trail={
                  <Chip state={sub.in_force === 'full' ? 'sea' : 'plain'}>
                    {t('instructions.level.in_force', { level: sub.in_force })}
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
