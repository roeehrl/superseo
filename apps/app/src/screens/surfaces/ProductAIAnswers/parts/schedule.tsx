/** Schedule, prompt set version status, and round details drawer. Chapter 18a section 10.2 & §14 row 10. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Drawer,
  Empty,
  Facts,
  Field,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking } from './shared.tsx';

const { useRead, useReadPages, useAct, useForm, useGo } = screenHooks('ProductAIAnswers');

type Schedule = DataOf<'main', 'sample.schedule_get'>;
type Round = DataOf<'main', 'sample.round_list'>['items'][number];

const roundStateWords = {
  planned: 'productAIAnswers.rounds.state_planned',
  open: 'productAIAnswers.rounds.state_open',
  closed: 'productAIAnswers.rounds.state_closed',
  skipped: 'productAIAnswers.rounds.state_skipped',
  stopped: 'productAIAnswers.rounds.state_stopped',
} as const satisfies Record<Round['state'], string>;

const dayOptions = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

const dayWords = {
  monday: 'productAIAnswers.schedule.day_monday',
  tuesday: 'productAIAnswers.schedule.day_tuesday',
  wednesday: 'productAIAnswers.schedule.day_wednesday',
  thursday: 'productAIAnswers.schedule.day_thursday',
  friday: 'productAIAnswers.schedule.day_friday',
  saturday: 'productAIAnswers.schedule.day_saturday',
  sunday: 'productAIAnswers.schedule.day_sunday',
} as const;

function ScheduleDialog({
  schedule,
  onClose,
  onDone,
}: {
  schedule: Schedule;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('sample.schedule_set', {
    initial: {
      product_id: schedule.product_id,
      day: schedule.day,
      runs_per_round: schedule.runs_per_round,
    },
    source: { day: schedule.day, runs_per_round: schedule.runs_per_round },
    onDone: () => {
      onDone(t('productAIAnswers.schedule.saved'));
      onClose();
    },
  });
  const day = form.field('day');
  const runs = form.field('runs_per_round');

  return (
    <Asking
      title={t('productAIAnswers.schedule.edit')}
      closeLabel={t('productAIAnswers.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productAIAnswers.cancel')} onPress={onClose} anchor="cancel-schedule" />
          <ActButton
            form={form}
            label={t('productAIAnswers.schedule.save')}
            kind="ink"
            anchor="save-schedule"
          />
        </>
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          day: t('productAIAnswers.schedule.day'),
          runs_per_round: t('productAIAnswers.schedule.runs'),
        }}
      />
      <Field label={t('productAIAnswers.schedule.day')} error={day.error}>
        <Select
          value={day.value ?? schedule.day}
          onChange={(next) => day.onChange(next as Schedule['day'])}
          options={dayOptions.map((one) => ({ value: one, label: t(dayWords[one]) }))}
          closeLabel={t('productAIAnswers.close')}
          anchor="schedule-day"
        />
      </Field>
      <Field label={t('productAIAnswers.schedule.runs')} error={runs.error}>
        <Select
          value={String(runs.value ?? schedule.runs_per_round)}
          onChange={(next) => runs.onChange(Number(next))}
          options={['1', '2', '3', '4'].map((one) => ({ value: one, label: one }))}
          closeLabel={t('productAIAnswers.close')}
          anchor="schedule-runs"
        />
      </Field>
    </Asking>
  );
}

function RoundDrawer({ round, onClose }: { round: Round; onClose: () => void }) {
  const { t, format } = useWords();
  const detail = useRead('sample.round_get', { round_id: round.id }, { events: ['round.*'] });
  return (
    <Drawer
      open
      title={t('productAIAnswers.rounds.drawer_title')}
      closeLabel={t('productAIAnswers.close')}
      onClose={onClose}
      anchor="round-drawer"
    >
      <Reading read={detail}>
        {(data) => (
          <Stack gap={16}>
            <Facts
              items={[
                {
                  key: 'state',
                  term: t('productAIAnswers.rounds.state'),
                  value: t(roundStateWords[data.round.state]),
                },
                {
                  key: 'progress',
                  term: t('productAIAnswers.rounds.progress'),
                  value: `${format.number(data.round.read)} / ${format.number(data.round.planned)}`,
                },
                {
                  key: 'cost',
                  term: t('productAIAnswers.rounds.cost'),
                  value: format.money(data.round.cost_micros),
                },
              ]}
            />
            <Table
              label={t('productAIAnswers.rounds.drawer_title')}
              rows={data.engines}
              keyOf={(e) => `${e.engine}-${e.interface}`}
              columns={[
                { key: 'engine', head: t('productAIAnswers.rounds.engine'), cell: (e) => e.name },
                {
                  key: 'planned',
                  head: t('productAIAnswers.rounds.planned'),
                  numeric: true,
                  cell: (e) => format.number(e.planned),
                },
                {
                  key: 'answered',
                  head: t('productAIAnswers.rounds.answered'),
                  numeric: true,
                  cell: (e) => format.number(e.answered),
                },
                {
                  key: 'failed',
                  head: t('productAIAnswers.rounds.failed'),
                  numeric: true,
                  cell: (e) => format.number(e.failed),
                },
                {
                  key: 'named',
                  head: t('productAIAnswers.rounds.named'),
                  numeric: true,
                  cell: (e) => format.number(e.named),
                },
              ]}
            />
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

export function ScheduleAndRounds({
  productId,
  productKey,
  schedule,
  setInfo,
  rounds,
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  schedule: ReturnType<typeof useRead<'sample.schedule_get'>>;
  setInfo: ReturnType<typeof useRead<'sample.set_get'>>;
  rounds: ReturnType<typeof useReadPages<'sample.round_list'>>;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productAIAnswers.archived.about') : undefined;
  const go = useGo();
  const [editing, setEditing] = useState(false);
  const [openRound, setOpenRound] = useState<Round | null>(null);

  const releaseAct = useAct('sample.set_release', {
    refresh: ['sample.set_get', 'sample.schedule_get'],
    onDone: () => onDone(t('productAIAnswers.schedule.released')),
  });

  const nextSet = setInfo.state === 'ready' ? setInfo.data.next : null;
  const currentSet = setInfo.state === 'ready' ? setInfo.data.current : null;

  return (
    <Stack gap={16}>
      <Card
        level={2}
        title={t('productAIAnswers.schedule.title')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('productAIAnswers.open_prompts')}
              size="small"
              kind="ghost"
              href={go.to('AnswerPrompt', { product: productKey })}
            />
            {schedule.state === 'ready' ? (
              <Button
                label={t('productAIAnswers.schedule.edit')}
                size="small"
                disabled={isArchived}
                reason={archivedReason}
                onPress={() => setEditing(true)}
                anchor="edit-schedule"
              />
            ) : null}
          </Row>
        }
      >
        <ActAnswer
          act={releaseAct}
          label={t('productAIAnswers.schedule.release', { version: nextSet?.version ?? 0 })}
        />
        <Reading read={schedule}>
          {(data) => (
            <Stack gap={12}>
              <Facts
                items={[
                  { key: 'day', term: t('productAIAnswers.schedule.day'), value: t(dayWords[data.day]) },
                  {
                    key: 'runs',
                    term: t('productAIAnswers.schedule.runs'),
                    value: format.number(data.runs_per_round),
                  },
                  {
                    key: 'next',
                    term: t('productAIAnswers.schedule.next_round'),
                    value: format.dateTime(data.next_round.opens_at),
                  },
                  {
                    key: 'cost',
                    term: t('productAIAnswers.schedule.window_cost'),
                    value: format.money(data.window_cost_micros),
                  },
                ]}
              />
              {currentSet !== null && currentSet.release.defaulted_at !== null ? (
                <Note
                  state="watch"
                  title={t('productAIAnswers.schedule.defaulted', {
                    version: currentSet.version,
                    at: format.dateTime(currentSet.release.defaulted_at),
                  })}
                  actions={
                    currentSet.release.can_undo ? (
                      <Button
                        label={t('productAIAnswers.schedule.review_undo')}
                        size="small"
                        kind="ghost"
                        href={go.to('AnswerPrompt', { product: productKey })}
                        anchor="review-defaulted-set"
                      />
                    ) : undefined
                  }
                />
              ) : null}
              {nextSet !== null ? (
                <Note
                  state="sea"
                  title={
                    nextSet.state === 'waiting_release'
                      ? t('productAIAnswers.schedule.next_approval', {
                          version: nextSet.version,
                          added: format.number(nextSet.changes.added.length),
                          retired: format.number(nextSet.changes.retired.length),
                        })
                      : t('productAIAnswers.schedule.next_waiting', {
                          version: nextSet.version,
                          added: format.number(nextSet.changes.added.length),
                          retired: format.number(nextSet.changes.retired.length),
                        })
                  }
                  actions={
                    <Row wrap gap={8}>
                      {nextSet.release.approval_id !== null ? (
                        <Button
                          label={t('productAIAnswers.schedule.open_approval')}
                          size="small"
                          kind="ghost"
                          href={go.to('ApprovalDetail', { approval: nextSet.release.approval_id })}
                          anchor="open-set-approval"
                        />
                      ) : null}
                      {nextSet.state === 'draft' ? (
                        <ActButton
                          act={releaseAct}
                          input={{ product_id: productId, prompt_set_id: nextSet.id }}
                          label={t('productAIAnswers.schedule.release', { version: nextSet.version })}
                          size="small"
                          disabled={isArchived}
                          reason={archivedReason}
                          elsewhere
                          anchor="release-next-set"
                        />
                      ) : null}
                    </Row>
                  }
                >
                  <Text size="small" tone="dim">
                    {nextSet.release.default_action === 'release' && nextSet.release.answer_by !== null
                      ? t('productAIAnswers.schedule.wait_default', {
                          at: format.dateTime(nextSet.release.answer_by),
                        })
                      : t('productAIAnswers.schedule.wait_person')}
                  </Text>
                </Note>
              ) : null}
            </Stack>
          )}
        </Reading>
      </Card>

      <Card level={2} title={t('productAIAnswers.rounds.title')}>
        <ListReading read={rounds} empty={<Empty icon="clock">{t('productAIAnswers.rounds.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productAIAnswers.rounds.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `round-${row.id}`}
                columns={[
                  {
                    key: 'opened',
                    head: t('productAIAnswers.schedule.next_round'),
                    cell: (row) => (
                      <Row wrap gap={6}>
                        <Text>{format.dateTime(row.opens_at)}</Text>
                        {row.in_headline ? null : (
                          <Chip state="plain">{t('productAIAnswers.rounds.extra')}</Chip>
                        )}
                      </Row>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('productAIAnswers.rounds.state'),
                    cell: (row) => (
                      <Chip
                        state={
                          row.state === 'closed'
                            ? 'fair'
                            : row.state === 'open'
                              ? 'sea'
                              : row.state === 'stopped'
                                ? 'foul'
                                : 'watch'
                        }
                      >
                        {t(roundStateWords[row.state])}
                      </Chip>
                    ),
                  },
                  {
                    key: 'progress',
                    head: t('productAIAnswers.rounds.progress'),
                    numeric: true,
                    cell: (row) => `${format.number(row.read)} / ${format.number(row.planned)}`,
                  },
                  {
                    key: 'cost',
                    head: t('productAIAnswers.rounds.cost'),
                    numeric: true,
                    cell: (row) => format.money(row.cost_micros),
                  },
                  {
                    key: 'actions',
                    head: t('productAIAnswers.actions'),
                    quiet: true,
                    cell: (row) => (
                      <Button
                        label={t('productAIAnswers.rounds.details')}
                        name={t('productAIAnswers.rounds.details_one', { id: row.id })}
                        size="small"
                        onPress={() => setOpenRound(row)}
                        anchor={`round-open-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {rounds.hasMore ? (
                <Button label={t('productAIAnswers.show_more')} onPress={rounds.more} anchor="rounds-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {editing && schedule.state === 'ready' ? (
        <ScheduleDialog schedule={schedule.data} onClose={() => setEditing(false)} onDone={onDone} />
      ) : null}
      {openRound === null ? null : <RoundDrawer round={openRound} onClose={() => setOpenRound(null)} />}
    </Stack>
  );
}
