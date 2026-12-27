/** Steps and people sections for SequenceDetail. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Cols,
  type Column,
  Empty,
  Link,
  Note,
  Row,
  SectionHead,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import {
  enrollmentStateTone,
  heldReasonWords,
  type SequenceDetailData,
  type SequencePerson,
  stoppedReasonWords,
} from './shared.ts';

const { useAct, useGo } = screenHooks('SequenceDetail');

export function StepsSection({ sequence }: { sequence: SequenceDetailData }) {
  const { t, format } = useWords();

  return (
    <Stack gap={12}>
      <SectionHead title={`${t('sequenceDetail.steps.title')} · ${t('sequenceDetail.steps.note')}`} />
      {sequence.step_texts.length === 0 ? (
        <Empty icon="list">{t('sequenceDetail.steps.empty')}</Empty>
      ) : (
        <Cols min={280} gap={16}>
          {sequence.step_texts.map((step) => {
            const authorLabel =
              step.author_kind === 'person'
                ? t('sequenceDetail.steps.author_person')
                : step.author_kind === 'person_agent'
                  ? t('sequenceDetail.steps.author_person_agent')
                  : t('sequenceDetail.steps.author_platform_agent');
            return (
              <Card
                key={step.id}
                title={t('sequenceDetail.steps.step_heading', { n: step.position })}
                note={
                  step.position === 1
                    ? t('sequenceDetail.steps.day_one')
                    : t('sequenceDetail.steps.wait_after', { count: step.wait_days })
                }
                anchor={`step-${step.position}`}
                footer={
                  <Text size="tiny" tone="faint">
                    {authorLabel}
                  </Text>
                }
              >
                <Stack gap={12}>
                  <Text size="small" weight={600}>
                    {step.subject ?? t('sequenceDetail.steps.subject_reply')}
                  </Text>
                  <Card ground="chart" label={t('sequenceDetail.steps.step_heading', { n: step.position })}>
                    <Stack gap={6}>
                      <Text size="small">{step.body}</Text>
                      {sequence.opt_out_line ? (
                        <Text size="tiny" tone="faint">
                          {t('sequenceDetail.steps.opt_out_line', { line: sequence.opt_out_line })}
                        </Text>
                      ) : null}
                    </Stack>
                  </Card>
                  <Row wrap gap={6}>
                    <Tag>{t('sequenceDetail.steps.words', { count: step.words })}</Tag>
                    <Tag>{`${t('sequenceDetail.steps.sent')}: ${format.number(step.sent)}`}</Tag>
                    <Tag>{`${t('sequenceDetail.steps.replies')}: ${format.number(step.replies)}`}</Tag>
                    {step.bounced > 0 ? (
                      <Tag look="ink">{`${t('sequenceDetail.steps.bounced')}: ${format.number(step.bounced)}`}</Tag>
                    ) : null}
                    {step.planned > 0 ? (
                      <Tag>{`${t('sequenceDetail.steps.planned')}: ${format.number(step.planned)}`}</Tag>
                    ) : null}
                  </Row>
                </Stack>
              </Card>
            );
          })}
        </Cols>
      )}
      <Note title={t('sequenceDetail.people.stop_rules_title')}>
        <Row wrap gap={8}>
          <Chip state="plain">{t('sequenceDetail.people.stop_rule.1')}</Chip>
          <Chip state="plain">{t('sequenceDetail.people.stop_rule.2')}</Chip>
          <Chip state="plain">{t('sequenceDetail.people.stop_rule.3')}</Chip>
          <Chip state="plain">{t('sequenceDetail.people.stop_rule.4')}</Chip>
          <Chip state="plain">{t('sequenceDetail.people.stop_rule.5')}</Chip>
        </Row>
      </Note>
    </Stack>
  );
}

export function PeopleSection({
  sequence,
  onAddPeople,
}: {
  sequence: SequenceDetailData;
  onAddPeople: () => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const remove = useAct('outreach.sequence_remove', {
    refresh: ['outreach.sequence_get', 'outreach.sequence_preview'],
  });

  const heldBeforeFirst = sequence.people_in_it.filter((p) => p.state === 'held' && p.first_sent_at === null);

  // Group people by their start day (or "Not started yet").
  const groups = new Map<string, SequencePerson[]>();
  for (const person of sequence.people_in_it) {
    const key = person.first_sent_at ? person.first_sent_at.slice(0, 10) : 'waiting';
    const current = groups.get(key) ?? [];
    current.push(person);
    groups.set(key, current);
  }

  const columns: readonly Column<SequencePerson>[] = [
    {
      key: 'person',
      head: t('sequenceDetail.people.col.person'),
      share: 2.2,
      text: (row) => `${row.name} · ${row.lead.name}`,
      cell: (row) => (
        <Stack gap={2}>
          <Link href={go.to('LeadDetail', { lead: row.lead.id })}>
            <Text size="small" weight={600}>
              {row.lead.name}
            </Text>
          </Link>
          <Text size="tiny" tone="dim">
            {[row.name, row.role].filter(Boolean).join(' · ')}
          </Text>
          <Text size="tiny" face="mono" tone="faint">
            {row.address ?? t('sequenceDetail.people.no_address')}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'step',
      head: t('sequenceDetail.people.col.step'),
      numeric: true,
      share: 0.6,
      cell: (row) => format.number(row.step_sent),
    },
    {
      key: 'state',
      head: t('sequenceDetail.people.col.state'),
      share: 1.4,
      text: (row) => stateWord(locale, 'sequence_enrollments', row.state),
      cell: (row) => (
        <Stack gap={2}>
          <Row>
            <Chip state={enrollmentStateTone[row.state]}>
              {stateWord(locale, 'sequence_enrollments', row.state)}
            </Chip>
          </Row>
          {row.held?.reason ? (
            <Text size="tiny" tone="dim">
              {t(heldReasonWords[row.held.reason])}
              {row.held.until
                ? ` · ${t('sequenceDetail.people.held_until', { day: format.day(row.held.until) })}`
                : ''}
            </Text>
          ) : null}
          {row.stopped_reason ? (
            <Text size="tiny" tone="dim">
              {t(stoppedReasonWords[row.stopped_reason])}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'facts',
      head: t('sequenceDetail.people.col.facts'),
      share: 2.2,
      text: (row) =>
        row.standing_approval_id ? t('sequenceDetail.people.standing_chip') : (row.fit_summary ?? ''),
      cell: (row) => (
        <Stack gap={4}>
          {row.standing_approval_id ? (
            <Row>
              <Link href={go.to('StandingApprovalDetail', { standing: row.standing_approval_id })}>
                <Chip state="sea">{t('sequenceDetail.people.standing_chip')}</Chip>
              </Link>
            </Row>
          ) : null}
          {row.fit_summary ? (
            <Text size="tiny" tone="dim">
              {row.fit_summary}
            </Text>
          ) : null}
          {row.qualified_by.map((fact) => (
            <Text key={fact.id} size="tiny" tone="faint">
              {fact.criterion ? `${fact.criterion}: ${fact.claim}` : fact.claim}
            </Text>
          ))}
        </Stack>
      ),
    },
    {
      key: 'actions',
      head: t('sequenceDetail.people.col.actions'),
      quiet: true,
      share: 1,
      text: (_row) => t('sequenceDetail.remove_person'),
      cell: (row) =>
        row.state === 'stopped' || row.state === 'done' ? null : (
          <ActButton
            act={remove}
            input={{ sequence_id: sequence.id, person_id: row.person_id }}
            label={t('sequenceDetail.remove_person')}
            name={t('sequenceDetail.remove_person_one', { name: row.name })}
            size="small"
            kind="ghost"
            anchor={`remove-person-${row.person_id}`}
            elsewhere
          />
        ),
    },
  ];

  return (
    <Stack gap={12}>
      <SectionHead
        title={`${t('sequenceDetail.people.title')} · ${t('sequenceDetail.people.note', { count: sequence.people.all })}`}
        actions={
          sequence.state === 'draft' ? (
            <Button
              label={t('sequenceDetail.add_people')}
              size="small"
              icon="plus"
              onPress={onAddPeople}
              anchor="add-people"
            />
          ) : undefined
        }
      />
      <ActAnswer act={remove} label={t('sequenceDetail.remove_person')} />
      {sequence.people_in_it.length === 0 ? (
        <Empty
          icon="people"
          action={<Button label={t('sequenceDetail.add_people')} size="small" onPress={onAddPeople} />}
        >
          {t('sequenceDetail.people.empty')}
        </Empty>
      ) : (
        <Stack gap={16}>
          {Array.from(groups.entries()).map(([dayKey, people]) => (
            <Card
              key={dayKey}
              title={
                dayKey === 'waiting'
                  ? t('sequenceDetail.people.group_waiting')
                  : t('sequenceDetail.people.group_day', { day: format.day(dayKey) })
              }
              note={t('sequenceDetail.people.group_count', { count: people.length })}
              body="flush"
            >
              <Table
                label={dayKey === 'waiting' ? t('sequenceDetail.people.group_waiting') : dayKey}
                columns={columns}
                rows={people}
                keyOf={(row) => row.enrollment_id}
                anchorOf={(row) => `person-${row.person_id}`}
                minWidth={760}
              />
            </Card>
          ))}
        </Stack>
      )}
      {heldBeforeFirst.length > 0 ? (
        <Card title={t('sequenceDetail.people.held_title')} note={t('sequenceDetail.people.held_note')}>
          <Stack gap={8}>
            {heldBeforeFirst.map((person) => (
              <Row key={person.enrollment_id} wrap gap={8}>
                <Link href={go.to('LeadDetail', { lead: person.lead.id })}>
                  <Text size="small" weight={600}>
                    {person.lead.name}
                  </Text>
                </Link>
                <Text size="small" tone="dim">
                  {person.held?.reason ? t(heldReasonWords[person.held.reason]) : person.name}
                </Text>
                <Button
                  label={t('sequenceDetail.open_mailboxes')}
                  size="small"
                  kind="ghost"
                  href={go.to('Mailboxes', {})}
                />
              </Row>
            ))}
          </Stack>
        </Card>
      ) : null}
    </Stack>
  );
}
