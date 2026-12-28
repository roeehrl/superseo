/** The main Leads table with row actions and dialogs for close, snooze, stage, delete. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import {
  closedReasons,
  closedReasonWords,
  emailCheckWords,
  type Lead,
  type LeadClosedReason,
  type LeadStage,
  stages,
  stageTones,
  stageWords,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Leads');

export function LeadsTable({
  list,
  hasFilters,
  onClearFilters,
  onDialogChange,
}: {
  list: ReadPages<DataOf<'main', 'lead.list'>>;
  hasFilters: boolean;
  onClearFilters: () => void;
  onDialogChange?: (open: boolean) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [closing, setClosing] = useState<Lead | null>(null);
  const [closeReason, setCloseReason] = useState<LeadClosedReason>('declined');
  const [closeNote, setCloseNote] = useState('');

  const [snoozing, setSnoozing] = useState<Lead | null>(null);
  const [snoozeUntil, setSnoozeUntil] = useState('');
  const [snoozeNote, setSnoozeNote] = useState('');

  const [staging, setStaging] = useState<Lead | null>(null);
  const [nextStage, setNextStage] = useState<LeadStage>('qualified');
  const [stageCloseReason, setStageCloseReason] = useState<LeadClosedReason>('declined');
  const [stageNote, setStageNote] = useState('');

  const qualify = useAct('lead.qualify', { refresh: ['lead.list'] });
  const close = useAct('lead.close', {
    refresh: ['lead.list'],
    onDone: () => {
      setClosing(null);
      setCloseNote('');
    },
  });
  const snooze = useAct('lead.snooze', {
    refresh: ['lead.list'],
    onDone: () => {
      setSnoozing(null);
      setSnoozeUntil('');
      setSnoozeNote('');
    },
  });
  const setStage = useAct('lead.stage_set', {
    refresh: ['lead.list'],
    onDone: () => {
      setStaging(null);
      setStageNote('');
    },
  });
  const remove = useAct('lead.delete', { refresh: ['lead.list'] });
  const anyDialogOpen = closing !== null || snoozing !== null || staging !== null;

  useEffect(() => {
    onDialogChange?.(anyDialogOpen);
  }, [anyDialogOpen, onDialogChange]);

  const total = list.beside?.counts.all ?? null;

  return (
    <Stack gap={8}>
      <ActAnswer
        act={qualify}
        label={t('leads.action.qualify')}
        done={
          qualify.now.state === 'ok'
            ? qualify.now.data.qualified
              ? t('leads.action.qualified_done', { name: qualify.now.data.lead.name })
              : t('leads.action.qualified_lacks', {
                  name: qualify.now.data.lead.name,
                  items: qualify.now.data.lacks.map((l) => l.criterion ?? l.what).join(', '),
                })
            : undefined
        }
      />
      <ActAnswer
        act={remove}
        label={t('leads.action.delete')}
        done={
          remove.now.state === 'ok'
            ? t('leads.action.deleted_done', {
                name: remove.now.data.name,
                kept: format.number(remove.now.data.do_not_contact_kept),
              })
            : undefined
        }
      />

      <ListReading
        read={list}
        empty={
          <Empty
            icon="people"
            action={
              hasFilters ? (
                <Button label={t('leads.table.filter.clear')} onPress={onClearFilters} />
              ) : undefined
            }
          >
            {hasFilters ? t('leads.table.empty_filtered') : t('leads.table.empty')}
          </Empty>
        }
      >
        {(items) => (
          <Stack gap={8}>
            <Table<Lead>
              label={t('leads.table.label')}
              rows={items}
              keyOf={(row) => row.id}
              anchorOf={(row) => `lead-${row.id}`}
              hrefOf={(row) => go.to('LeadDetail', { lead: row.id })}
              dense
              minWidth={1180}
              columns={[
                {
                  key: 'org',
                  head: t('leads.table.col.org'),
                  share: 2,
                  text: (row) => row.name,
                  cell: (row) => {
                    const placeParts = [
                      row.city,
                      row.country,
                      row.people_count !== null
                        ? t('leads.table.people_count', { count: row.people_count })
                        : null,
                    ].filter(Boolean);
                    return (
                      <Col gap={4}>
                        <Text weight={600}>{row.name}</Text>
                        {placeParts.length === 0 ? null : (
                          <Text size="small" tone="faint">
                            {placeParts.join(' · ')}
                          </Text>
                        )}
                        <Row wrap gap={4}>
                          {row.city_source_url === null ? null : <Tag>{t('leads.table.city_source')}</Tag>}
                          {row.people_count_source_url === null ? null : (
                            <Tag>{t('leads.table.people_source')}</Tag>
                          )}
                        </Row>
                      </Col>
                    );
                  },
                },
                {
                  key: 'person',
                  head: t('leads.table.col.person'),
                  share: 1.5,
                  text: (row) => row.person?.name ?? t('leads.table.no_person'),
                  cell: (row) =>
                    row.person === null ? (
                      <Text size="small" tone="faint">
                        {t('leads.table.no_person')}
                      </Text>
                    ) : (
                      <Col gap={4}>
                        <Text size="small" weight={500}>
                          {row.person.name}
                        </Text>
                        {row.person.role === null ? null : (
                          <Text size="small" tone="faint">
                            {row.person.role}
                          </Text>
                        )}
                        <Text size="tiny" tone="faint">
                          {t(emailCheckWords[row.person.email_check])}
                        </Text>
                      </Col>
                    ),
                },
                {
                  key: 'why',
                  head: t('leads.table.col.why'),
                  share: 2.2,
                  text: (row) => row.why?.claim ?? row.fit.summary ?? t('leads.table.no_why'),
                  cell: (row) => (
                    <Col gap={4}>
                      <Text
                        size="small"
                        tone={row.why === null && row.fit.summary === null ? 'faint' : 'ink'}
                      >
                        {row.why?.claim ?? row.fit.summary ?? t('leads.table.no_why')}
                      </Text>
                      {row.why === null ? null : (
                        <Text size="tiny" tone="faint">
                          {t('leads.table.source_read', { day: format.day(row.why.read_at) })}
                        </Text>
                      )}
                    </Col>
                  ),
                },
                {
                  key: 'stage',
                  head: t('leads.table.col.stage'),
                  share: 1.4,
                  text: (row) => t(stageWords[row.stage]),
                  cell: (row) => (
                    <Col gap={4}>
                      <Row>
                        <Chip state={stageTones[row.stage]}>{t(stageWords[row.stage])}</Chip>
                      </Row>
                      {row.closed === null ? null : (
                        <Text size="tiny" tone="dim">
                          {t(closedReasonWords[row.closed.reason])}
                        </Text>
                      )}
                      {row.do_not_contact ? <Tag>{t('leads.table.mark.dnc')}</Tag> : null}
                      {row.snoozed_until === null ? null : (
                        <Text size="tiny" tone="watch">
                          {t('leads.table.mark.snoozed', { day: format.day(row.snoozed_until) })}
                        </Text>
                      )}
                      {row.place?.held != null ? (
                        <Row wrap gap={4}>
                          <Text size="tiny" tone="watch">
                            {t('leads.table.mark.held')}
                          </Text>
                          <Button
                            label={t('leads.table.mark.held_link')}
                            size="small"
                            kind="ghost"
                            href={go.to('Mailboxes', {})}
                          />
                        </Row>
                      ) : null}
                    </Col>
                  ),
                },
                {
                  key: 'last_touch',
                  head: t('leads.table.col.last_touch'),
                  share: 1.0,
                  text: (row) =>
                    row.last_touch === null ? t('leads.table.no_last_touch') : format.day(row.last_touch.at),
                  cell: (row) => (
                    <Text size="small" face="mono" tone={row.last_touch === null ? 'faint' : 'dim'}>
                      {row.last_touch === null
                        ? t('leads.table.no_last_touch')
                        : format.day(row.last_touch.at)}
                    </Text>
                  ),
                },
                {
                  key: 'next',
                  head: t('leads.table.col.next'),
                  share: 1.4,
                  text: (row) =>
                    row.next_step?.text ??
                    (row.waits !== null ? t('leads.table.mark.waits') : t('leads.table.no_next')),
                  cell: (row) => (
                    <Text size="small" tone={row.waits !== null ? 'magenta' : 'dim'}>
                      {row.next_step?.text ??
                        (row.waits !== null
                          ? t('leads.table.mark.waits')
                          : row.place !== null
                            ? t('leads.table.sequence_progress', {
                                sent: format.number(row.place.step_sent),
                                total: format.number(row.place.steps),
                              })
                            : t('leads.table.no_next'))}
                    </Text>
                  ),
                },
                {
                  key: 'actions',
                  head: t('leads.table.col.actions'),
                  share: 2.6,
                  cell: (row) => (
                    <Row gap={4}>
                      {row.stage === 'found' ? (
                        <ActButton
                          act={qualify}
                          input={{ lead_id: row.id }}
                          label={t('leads.action.qualify')}
                          name={t('leads.action.qualify_name', { name: row.name })}
                          size="small"
                          kind="ghost"
                          elsewhere
                        />
                      ) : null}
                      {row.stage !== 'closed' ? (
                        <Button
                          label={t('leads.action.close')}
                          name={t('leads.action.close_name', { name: row.name })}
                          size="small"
                          kind="ghost"
                          onPress={() => {
                            setClosing(row);
                            setCloseReason('declined');
                            setCloseNote('');
                          }}
                        />
                      ) : null}
                      <Button
                        label={t('leads.action.snooze')}
                        name={t('leads.action.snooze_name', { name: row.name })}
                        size="small"
                        kind="ghost"
                        onPress={() => {
                          setSnoozing(row);
                          setSnoozeUntil('');
                          setSnoozeNote('');
                        }}
                      />
                      <Button
                        label={t('leads.action.stage')}
                        name={t('leads.action.stage_name', { name: row.name })}
                        size="small"
                        kind="ghost"
                        onPress={() => {
                          setStaging(row);
                          setNextStage(row.stage);
                          setStageNote('');
                        }}
                      />
                      <ActButton
                        act={remove}
                        input={{ lead_id: row.id }}
                        label={t('leads.action.delete')}
                        name={t('leads.action.delete_name', { name: row.name })}
                        size="small"
                        kind="ghost"
                        elsewhere
                      />
                    </Row>
                  ),
                },
              ]}
            />
            {total === null ? null : (
              <Text size="small" tone="faint">
                {t('leads.table.showing', {
                  shown: format.number(items.length),
                  total: format.number(total),
                })}
              </Text>
            )}
          </Stack>
        )}
      </ListReading>

      <Modal
        open={closing !== null}
        title={closing === null ? '' : t('leads.close.title', { name: closing.name })}
        closeLabel={t('leads.cancel')}
        onClose={() => setClosing(null)}
        footer={
          <>
            <Button label={t('leads.cancel')} onPress={() => setClosing(null)} />
            {closing === null ? null : (
              <ActButton
                act={close}
                input={{ lead_id: closing.id, reason: closeReason, note: closeNote }}
                label={t('leads.close.submit')}
                kind="ink"
                elsewhere
              />
            )}
          </>
        }
      >
        <Stack gap={12}>
          <ActAnswer act={close} label={t('leads.action.close')} />
          <Field label={t('leads.close.reason')}>
            <Select
              value={closeReason}
              onChange={(val) => setCloseReason(val as LeadClosedReason)}
              options={closedReasons.map((reason) => ({
                value: reason,
                label: t(closedReasonWords[reason]),
              }))}
              closeLabel={t('leads.cancel')}
            />
          </Field>
          <Field label={t('leads.close.note')}>
            <Input value={closeNote} onChange={setCloseNote} anchor="close-note" />
          </Field>
        </Stack>
      </Modal>

      <Modal
        open={snoozing !== null}
        title={snoozing === null ? '' : t('leads.snooze.title', { name: snoozing.name })}
        closeLabel={t('leads.cancel')}
        onClose={() => setSnoozing(null)}
        footer={
          <>
            <Button label={t('leads.cancel')} onPress={() => setSnoozing(null)} />
            {snoozing === null ? null : (
              <ActButton
                act={snooze}
                input={{
                  lead_id: snoozing.id,
                  ...(snoozeUntil.trim() === '' ? {} : { until: snoozeUntil.trim() }),
                  note: snoozeNote,
                }}
                label={t('leads.snooze.submit')}
                kind="ink"
                elsewhere
              />
            )}
          </>
        }
      >
        <Stack gap={12}>
          <ActAnswer act={snooze} label={t('leads.action.snooze')} />
          <Field label={t('leads.snooze.until')} hint={t('leads.snooze.until_hint')}>
            <Input value={snoozeUntil} onChange={setSnoozeUntil} anchor="snooze-until" />
          </Field>
          <Field label={t('leads.snooze.note')}>
            <Input value={snoozeNote} onChange={setSnoozeNote} anchor="snooze-note" />
          </Field>
        </Stack>
      </Modal>

      <Modal
        open={staging !== null}
        title={staging === null ? '' : t('leads.stage.title', { name: staging.name })}
        closeLabel={t('leads.cancel')}
        onClose={() => setStaging(null)}
        footer={
          <>
            <Button label={t('leads.cancel')} onPress={() => setStaging(null)} />
            {staging === null ? null : (
              <ActButton
                act={setStage}
                input={{
                  lead_id: staging.id,
                  stage: nextStage,
                  ...(nextStage === 'closed' ? { closed_reason: stageCloseReason } : {}),
                  note: stageNote,
                }}
                label={t('leads.stage.submit')}
                kind="ink"
                elsewhere
              />
            )}
          </>
        }
      >
        <Stack gap={12}>
          <ActAnswer act={setStage} label={t('leads.action.stage')} />
          <Note state="watch">{t('leads.stage.warning')}</Note>
          <Field label={t('leads.stage.label')}>
            <Select
              value={nextStage}
              onChange={(val) => setNextStage(val as LeadStage)}
              options={stages.map((one) => ({ value: one, label: t(stageWords[one]) }))}
              closeLabel={t('leads.cancel')}
            />
          </Field>
          {nextStage === 'closed' ? (
            <Field label={t('leads.stage.closed_reason')}>
              <Select
                value={stageCloseReason}
                onChange={(val) => setStageCloseReason(val as LeadClosedReason)}
                options={closedReasons.map((reason) => ({
                  value: reason,
                  label: t(closedReasonWords[reason]),
                }))}
                closeLabel={t('leads.cancel')}
              />
            </Field>
          ) : null}
          <Field label={t('leads.stage.note')}>
            <Input value={stageNote} onChange={setStageNote} anchor="stage-note" />
          </Field>
        </Stack>
      </Modal>
    </Stack>
  );
}
