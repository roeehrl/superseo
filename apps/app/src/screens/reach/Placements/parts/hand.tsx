/** Record a post made by hand and the "How we know something is live" card. Chapter 18a section 11.2. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Segments,
  Select,
  Stack,
  Text,
  Way,
} from '@superseo/ui';
import { useState } from 'react';
import type { Placement, TaskItem } from './shared.ts';

const { useReadPages, useAct } = screenHooks('Placements');

export function RecordByHandCard() {
  const { t } = useWords();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];
  const tasks = useReadPages(
    'task.list',
    { states: ['needs_person', 'scheduled', 'preparing'], limit: 50 },
    { events: ['task.*', 'placement.*'] },
  );
  const byHandTasks = tasks.items.filter((task) => task.route === 'by_hand' || task.group === 'post_by_hand');

  const [selectedTask, setSelectedTask] = useState<string>('none');
  const [answer, setAnswer] = useState<'yes' | 'later' | 'skip'>('yes');
  const [url, setUrl] = useState('');
  const [postedAt, setPostedAt] = useState('');
  const [productId, setProductId] = useState('');
  const [venueId, setVenueId] = useState('');
  const [snoozeAt, setSnoozeAt] = useState('');
  const [skipReason, setSkipReason] = useState('');

  const isDirty =
    url.trim() !== '' ||
    postedAt.trim() !== '' ||
    venueId.trim() !== '' ||
    snoozeAt.trim() !== '' ||
    skipReason.trim() !== '';
  useHold('dirty', isDirty);

  const trimmedSnooze = snoozeAt.trim();
  const isSnoozeValid = trimmedSnooze !== '' && !Number.isNaN(Date.parse(trimmedSnooze));
  const trimmedSkip = skipReason.trim();
  const isSkipValid = trimmedSkip.length >= 3;

  const record = useAct('placement.record', {
    refresh: ['placement.list', 'task.list'],
    onDone: () => {
      setUrl('');
      setPostedAt('');
      setSelectedTask('none');
    },
  });
  const snooze = useAct('task.snooze', {
    refresh: ['task.list'],
    onDone: () => setSnoozeAt(''),
  });
  const skip = useAct('task.skip', {
    refresh: ['task.list'],
    onDone: () => setSkipReason(''),
  });

  const taskOptions = [
    ...byHandTasks.map((task: TaskItem) => ({
      value: task.id,
      label: task.venue === null ? task.title : `${task.title} · ${task.venue.name}`,
    })),
    { value: 'none', label: t('placements.hand.task_none') },
  ];
  const chosenTask =
    selectedTask === 'none' ? null : (byHandTasks.find((task) => task.id === selectedTask) ?? null);
  const effectiveProductId = productId || products[0]?.id || '';
  const recordData = record.now.state === 'ok' ? record.now.data : null;

  return (
    <Card
      level={2}
      title={t('placements.hand.title')}
      note={t('placements.hand.sub')}
      anchor="record-by-hand"
    >
      <Stack gap={16}>
        <ListReading
          read={tasks}
          empty={
            <Text size="small" tone="dim">
              {t('placements.hand.none_tasks')}
            </Text>
          }
        >
          {(items) => {
            const matching = items.filter(
              (task) => task.route === 'by_hand' || task.group === 'post_by_hand',
            );
            return (
              <Stack gap={8}>
                {matching.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('placements.hand.none_tasks')}
                  </Text>
                ) : (
                  <Stack gap={8}>
                    <Note state="watch">
                      {t('placements.hand.pending_tasks', { count: matching.length })}
                    </Note>
                    <List label={t('placements.hand.title')}>
                      {matching.map((task, idx) => (
                        <ListRow
                          key={task.id}
                          title={task.title}
                          meta={task.venue?.name}
                          last={idx === matching.length - 1}
                          trail={
                            <Row wrap gap={4}>
                              <Button
                                label={t('placements.hand.quick_yes')}
                                name={t('placements.hand.quick_yes_name', { title: task.title })}
                                size="small"
                                kind="ink"
                                onPress={() => {
                                  setSelectedTask(task.id);
                                  setAnswer('yes');
                                }}
                              />
                              <Button
                                label={t('placements.hand.quick_later')}
                                name={t('placements.hand.quick_later_name', { title: task.title })}
                                size="small"
                                kind="ghost"
                                onPress={() => {
                                  setSelectedTask(task.id);
                                  setAnswer('later');
                                }}
                              />
                              <Button
                                label={t('placements.hand.quick_skip')}
                                name={t('placements.hand.quick_skip_name', { title: task.title })}
                                size="small"
                                kind="ghost"
                                onPress={() => {
                                  setSelectedTask(task.id);
                                  setAnswer('skip');
                                }}
                              />
                            </Row>
                          }
                        />
                      ))}
                    </List>
                  </Stack>
                )}
                {tasks.hasMore ? (
                  <Row>
                    <Button
                      label={t('placements.hand.load_more_tasks')}
                      size="small"
                      kind="ghost"
                      busy={tasks.isReadingMore}
                      onPress={tasks.more}
                    />
                  </Row>
                ) : null}
              </Stack>
            );
          }}
        </ListReading>

        <Field label={t('placements.hand.task_label')}>
          <Select
            value={selectedTask}
            onChange={(val) => setSelectedTask(val)}
            options={taskOptions}
            closeLabel={t('placements.detail.close')}
          />
        </Field>

        <Field label={t('placements.hand.answer_label')} group>
          <Segments<'yes' | 'later' | 'skip'>
            label={t('placements.hand.answer_label')}
            value={answer}
            onChange={setAnswer}
            options={[
              { value: 'yes', label: t('placements.hand.answer.yes') },
              { value: 'later', label: t('placements.hand.answer.later') },
              { value: 'skip', label: t('placements.hand.answer.skip') },
            ]}
          />
        </Field>

        {answer === 'yes' ? (
          <Stack gap={12}>
            <Field label={t('placements.hand.url_label')} hint={t('placements.hand.url_hint')}>
              <Input
                value={url}
                onChange={setUrl}
                type="url"
                placeholder={t('placements.hand.url_placeholder')}
                anchor="hand-url"
              />
            </Field>
            {chosenTask === null ? (
              <Row wrap gap={12}>
                <Col gap={4}>
                  <Field label={t('placements.hand.product_label')}>
                    <Select
                      value={effectiveProductId}
                      onChange={setProductId}
                      options={products.map((p) => ({ value: p.id, label: p.name }))}
                      closeLabel={t('placements.detail.close')}
                    />
                  </Field>
                </Col>
                <Col gap={4}>
                  <Field label={t('placements.hand.venue_label')} hint={t('placements.hand.venue_hint')}>
                    <Input value={venueId} onChange={setVenueId} anchor="hand-venue" />
                  </Field>
                </Col>
              </Row>
            ) : null}
            <Field label={t('placements.hand.when_label')} hint={t('placements.hand.when_hint')}>
              <Input value={postedAt} onChange={setPostedAt} anchor="hand-posted-at" />
            </Field>
            <ActButton
              act={record}
              input={{
                url: url.trim(),
                ...(chosenTask !== null
                  ? { task_id: chosenTask.id }
                  : {
                      ...(effectiveProductId === '' ? {} : { product_id: effectiveProductId }),
                      ...(venueId.trim() === '' ? {} : { venue_id: venueId.trim() }),
                    }),
                ...(postedAt.trim() === '' ? {} : { posted_at: postedAt.trim() }),
              }}
              label={t('placements.hand.submit')}
              kind="ink"
              anchor="hand-submit"
            />
            {recordData === null || recordData.over_pace.length === 0 ? null : (
              <Note state="watch" title={t('placements.hand.over_pace')}>
                <Stack gap={4}>
                  {recordData.over_pace.map((entry) => (
                    <Text key={entry.limit} size="small">
                      {entry.says}
                    </Text>
                  ))}
                  {recordData.tasks_held > 0 ? (
                    <Text size="small">
                      {t('placements.hand.tasks_held', { count: recordData.tasks_held })}
                    </Text>
                  ) : null}
                </Stack>
              </Note>
            )}
            <ActAnswer
              act={record}
              label={t('placements.hand.submit')}
              done={t('placements.hand.recorded')}
            />
          </Stack>
        ) : answer === 'later' ? (
          <Stack gap={12}>
            <Field
              label={t('placements.hand.snooze_until')}
              hint={t('placements.hand.snooze_hint')}
              error={
                trimmedSnooze !== '' && !isSnoozeValid ? t('placements.hand.snooze_required') : undefined
              }
            >
              <Input value={snoozeAt} onChange={setSnoozeAt} anchor="hand-snooze-at" />
            </Field>
            {chosenTask === null ? (
              <Empty icon="clock">{t('placements.hand.none_tasks')}</Empty>
            ) : (
              <ActButton
                act={snooze}
                input={{
                  task_id: chosenTask.id,
                  until: trimmedSnooze,
                }}
                disabled={!isSnoozeValid}
                reason={!isSnoozeValid ? t('placements.hand.snooze_required') : undefined}
                label={t('placements.hand.snooze_label')}
                anchor="hand-snooze-submit"
              />
            )}
            <ActAnswer
              act={snooze}
              label={t('placements.hand.snooze_label')}
              done={t('placements.hand.snooze_done')}
            />
          </Stack>
        ) : (
          <Stack gap={12}>
            <Field
              label={t('placements.hand.skip_reason')}
              hint={t('placements.hand.skip_hint')}
              error={trimmedSkip !== '' && !isSkipValid ? t('placements.hand.skip_required') : undefined}
            >
              <Input value={skipReason} onChange={setSkipReason} anchor="hand-skip-reason" />
            </Field>
            {chosenTask === null ? (
              <Empty icon="x">{t('placements.hand.none_tasks')}</Empty>
            ) : (
              <ActButton
                act={skip}
                input={{
                  task_id: chosenTask.id,
                  reason: trimmedSkip,
                }}
                disabled={!isSkipValid}
                reason={!isSkipValid ? t('placements.hand.skip_required') : undefined}
                label={t('placements.hand.skip_label')}
                anchor="hand-skip-submit"
              />
            )}
            <ActAnswer
              act={skip}
              label={t('placements.hand.skip_label')}
              done={t('placements.hand.skip_done')}
            />
          </Stack>
        )}

        <Way
          label={t('placements.hand.way.label')}
          words={{
            done: t('placements.hand.way.done'),
            now: t('placements.hand.way.now'),
            ahead: t('placements.hand.way.ahead'),
            failed: t('placements.hand.way.failed'),
          }}
          steps={[
            {
              key: '1',
              label: t('placements.hand.way.1'),
              note: t('placements.hand.way.1_note'),
              state: 'now',
            },
            {
              key: '2',
              label: t('placements.hand.way.2'),
              note: t('placements.hand.way.2_note'),
              state: 'ahead',
            },
            {
              key: '3',
              label: t('placements.hand.way.3'),
              note: t('placements.hand.way.3_note'),
              state: 'ahead',
            },
            {
              key: '4',
              label: t('placements.hand.way.4'),
              note: t('placements.hand.way.4_note'),
              state: 'ahead',
            },
          ]}
        />
      </Stack>
    </Card>
  );
}

export function HowWeKnowCard() {
  const { t } = useWords();
  return (
    <Card level={2} title={t('placements.how.title')} body="flush" footer={t('placements.how.cadence')}>
      <List label={t('placements.how.title')}>
        <ListRow title={t('placements.how.listener')} meta={t('placements.how.listener_note')} top />
        <ListRow title={t('placements.how.person')} meta={t('placements.how.person_note')} top />
        <ListRow title={t('placements.how.api')} meta={t('placements.how.api_note')} top last />
      </List>
    </Card>
  );
}

export function RemovedPlacementsCard({
  removed,
  onSelect,
}: {
  removed: readonly Placement[];
  onSelect: (id: string) => void;
}) {
  const { t, format } = useWords();
  const title =
    removed.length === 1 ? t('placements.removed_card.title') : t('placements.removed_card.title_many');
  return (
    <Card
      level={2}
      title={title}
      anchor="removed-card"
      actions={
        removed.length > 0 ? (
          <Chip state="foul">{t('placements.removed_card.count', { count: removed.length })}</Chip>
        ) : undefined
      }
      body={removed.length > 0 ? 'flush' : undefined}
    >
      {removed.length === 0 ? (
        <Text size="small" tone="dim">
          {t('placements.removed_card.empty')}
        </Text>
      ) : (
        <List label={title}>
          {removed.map((item, idx) => (
            <ListRow
              key={item.id}
              title={item.title ?? t('placements.table.untitled')}
              meta={`${item.place.name} · ${format.day(item.posted_at)}`}
              last={idx === removed.length - 1}
              trail={
                <Button
                  label={t('placements.removed_card.open')}
                  size="small"
                  kind="ghost"
                  onPress={() => onSelect(item.id)}
                />
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
