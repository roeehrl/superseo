/** What runs by the clock, the next first, and the change of a time. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Mono,
  Row,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { isBlank, type Schedule } from './operations.ts';

const { useForm, useAct } = screenHooks('AdminOperations');

/** The kinds that the operation takes. The clock of the queue itself is not one of them. */
type Settable = NonNullable<Parameters<ReturnType<typeof useSet>['act']>[0]>['kind'];
const useSet = () => useAct('job.schedule_set', { refresh: ['job.schedule_list'] });

function Change({ schedule }: { schedule: Schedule }) {
  const { t, format } = useWords();
  const kind = schedule.kind as Settable;
  const form = useForm('job.schedule_set', {
    initial: { kind, cron: schedule.cron },
    source: { cron: schedule.cron },
    record: kind,
    refresh: ['job.schedule_list'],
  });
  const back = useSet();
  const cron = form.field('cron');
  const isSame = (cron.value ?? '').trim() === schedule.cron;
  const isEmpty = isBlank(cron.value ?? undefined);
  return (
    <Stack>
      <Facts
        items={[
          { key: 'does', term: t('adminOperations.one.does'), value: schedule.does },
          { key: 'runs', term: t('adminOperations.clock.runs'), value: schedule.runs },
          {
            key: 'for_each',
            term: t('adminOperations.clock.for_each'),
            value: schedule.for_each ?? t('adminOperations.job.platform'),
          },
          {
            key: 'first',
            term: t('adminOperations.clock.first'),
            value: <Mono>{schedule.first_cron}</Mono>,
          },
          {
            key: 'next',
            term: t('adminOperations.clock.next'),
            value:
              schedule.next_run_at === null
                ? t('adminOperations.clock.no_next')
                : format.dateTime(schedule.next_run_at),
            anchor: 'schedule-next',
          },
        ]}
      />
      <ChangedNote changed={form.changed} labels={{ cron: t('adminOperations.clock.cron') }} />
      <Field
        label={t('adminOperations.clock.cron')}
        hint={t('adminOperations.clock.hint')}
        error={cron.error}
      >
        <Input
          mono
          value={cron.value ?? ''}
          onChange={cron.onChange}
          maxLength={200}
          anchor="schedule-cron"
        />
      </Field>
      <ActButton
        form={form}
        label={t('adminOperations.clock.save')}
        kind="ink"
        anchor="schedule-save"
        disabled={isSame || isEmpty}
        reason={isSame ? t('adminOperations.clock.same') : undefined}
        done={t('adminOperations.clock.saved')}
      />
      {schedule.is_changed || back.now.state !== 'idle' ? (
        <ActButton
          act={back}
          input={{ kind, cron: null }}
          label={t('adminOperations.clock.back')}
          anchor="schedule-back"
          disabled={!schedule.is_changed}
          done={t('adminOperations.clock.saved')}
        />
      ) : null}
    </Stack>
  );
}

export function Clock({ schedules }: { schedules: readonly Schedule[] }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [open, setOpen] = useState<string | null>(null);
  const opened = schedules.find(({ kind }) => kind === open);
  return (
    <Card
      title={t('adminOperations.clock.title')}
      level={2}
      body="flush"
      note={t('adminOperations.clock.about')}
      anchor="clock"
    >
      <Table
        label={t('adminOperations.clock.title')}
        rows={schedules}
        keyOf={({ kind }) => kind}
        anchorOf={({ kind }) => `schedule-${kind}`}
        minWidth={760}
        empty={<Empty icon="clock">{t('adminOperations.clock.none')}</Empty>}
        columns={[
          {
            key: 'kind',
            head: t('adminOperations.jobs.job'),
            share: 2.6,
            text: ({ kind }) => kind,
            cell: ({ kind, does }) => (
              <Col gap={2}>
                <Mono size="control" weight={600}>
                  {kind}
                </Mono>
                <Text size="small" tone="dim">
                  {does}
                </Text>
              </Col>
            ),
          },
          {
            key: 'runs',
            head: t('adminOperations.clock.runs'),
            share: 1.6,
            text: ({ cron }) => cron,
            cell: ({ runs, cron, is_changed }) => (
              <Col gap={2}>
                {/* The words are those of the design, and a time that was changed is no longer theirs. */}
                {is_changed ? (
                  <Chip state="watch">{t('adminOperations.clock.changed')}</Chip>
                ) : (
                  <Text size="small">{runs}</Text>
                )}
                <Mono size="small" tone="dim">
                  {cron}
                </Mono>
              </Col>
            ),
          },
          {
            key: 'last',
            head: t('adminOperations.clock.last'),
            text: ({ last_run_at }) => last_run_at ?? '',
            cell: ({ last_run_at }) => (
              <Text size="small" tone="dim">
                {last_run_at === null ? t('adminOperations.clock.no_last') : format.dateTime(last_run_at)}
              </Text>
            ),
          },
          {
            key: 'next',
            head: t('adminOperations.clock.next'),
            text: ({ next_run_at }) => next_run_at ?? '',
            cell: ({ next_run_at }) => (
              <Text size="small">
                {next_run_at === null ? t('adminOperations.clock.no_next') : format.dateTime(next_run_at)}
              </Text>
            ),
          },
          {
            key: 'do',
            head: t('adminOperations.jobs.do'),
            quiet: true,
            share: 0.8,
            text: () => '',
            cell: ({ kind, can_change }) =>
              can_change ? (
                <Row>
                  <Button
                    label={t('adminOperations.clock.change')}
                    name={t('adminOperations.clock.change_one', { kind })}
                    size="small"
                    anchor={`change-${kind}`}
                    onPress={() => setOpen(kind)}
                  />
                </Row>
              ) : (
                <Text size="small" tone="faint">
                  {t('adminOperations.clock.fixed')}
                </Text>
              ),
          },
        ]}
      />
      {opened === undefined ? null : (
        <Drawer
          open
          title={opened.kind}
          closeLabel={words('answer.close')}
          onClose={() => setOpen(null)}
          anchor="one-schedule"
        >
          <Change key={opened.kind} schedule={opened} />
        </Drawer>
      )}
    </Card>
  );
}
