/** A sequence: every email as one recipient gets it, what stops it, everybody on the list, and the emails a day. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  Facts,
  IconButton,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Prose,
  Row,
  SectionHead,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import type { SequencePayload } from './payload.ts';
import { noonOf, type Request } from './request.ts';

const { useRead, useGo } = screenHooks('ApprovalDetail');

type Preview = DataOf<'main', 'outreach.sequence_preview'>;

/** All emails of one recipient, in their order. */
function Emails({ payload }: { payload: SequencePayload }) {
  const { t, format } = useWords();
  const [place, setPlace] = useState(0);
  const { steps, messages, people, mailbox, opt_out_line } = payload;
  const enrolled = [...new Set(messages.map(({ enrollment_id }) => enrollment_id))];
  const one = enrolled[place];
  if (one === undefined) return <Text tone="dim">{t('approvalDetail.sequence.no_emails')}</Text>;
  const theirs = messages.filter(({ enrollment_id }) => enrollment_id === one);
  const person = people.find(({ address }) => address === theirs[0]?.to);
  return (
    <Card
      title={t('approvalDetail.sequence.as_recipient', { n: place + 1, count: enrolled.length })}
      actions={
        <Row gap={8}>
          <IconButton
            icon="left"
            label={t('approvalDetail.sequence.previous')}
            anchor="previous-recipient"
            disabled={place === 0}
            onPress={() => setPlace(place - 1)}
          />
          <IconButton
            icon="right"
            label={t('approvalDetail.sequence.next')}
            anchor="next-recipient"
            disabled={place === enrolled.length - 1}
            onPress={() => setPlace(place + 1)}
          />
        </Row>
      }
    >
      <Stack>
        <Facts
          items={[
            {
              key: 'from',
              term: t('approvalDetail.payload.from'),
              value: `${mailbox.sender_name} <${mailbox.address}>`,
            },
            {
              key: 'to',
              term: t('approvalDetail.payload.to'),
              value: `${person?.name ?? ''} <${theirs[0]?.to}>`.trim(),
            },
          ]}
        />
        {theirs.map(({ position, subject, body }) => {
          const wait = steps.find((step) => step.position === position)?.wait_days ?? 0;
          return (
            <Stack key={position} gap={12}>
              {position === 1 || wait === 0 ? null : (
                <Note icon="clock" state="watch" title={t('approvalDetail.sequence.wait', { count: wait })} />
              )}
              <Row wrap gap={8} justify="spread">
                <Text weight={600}>
                  {t('approvalDetail.sequence.step', { n: position, of: steps.length })}
                </Text>
                <Mono size="tiny" tone="faint">
                  {t('approvalDetail.bound.length_words', {
                    count: body.split(/\s+/).filter(Boolean).length,
                  })}
                </Mono>
              </Row>
              <Text size="small">
                {subject === null
                  ? t('approvalDetail.sequence.same_thread')
                  : t('approvalDetail.sequence.subject', { subject })}
              </Text>
              <Prose>{body}</Prose>
            </Stack>
          );
        })}
        {opt_out_line === null ? null : (
          <Text size="small" tone="dim">
            {t('approvalDetail.sequence.opt_out', { line: opt_out_line })}
          </Text>
        )}
        <Text size="tiny" tone="faint">
          {t('approvalDetail.sequence.last_at', { day: format.day(payload.not_after) })}
        </Text>
      </Stack>
    </Card>
  );
}

function Stops({ rules }: { rules: readonly string[] }) {
  const { t } = useWords();
  return (
    <Card
      title={t('approvalDetail.sequence.stops')}
      note={t('approvalDetail.sequence.stops_about')}
      body="flush"
    >
      <List label={t('approvalDetail.sequence.stops')}>
        {rules.map((rule, index) => (
          <ListRow key={rule} title={rule} last={index === rules.length - 1} />
        ))}
      </List>
    </Card>
  );
}

function Recipients({
  payload,
  preview,
  selectedPersonIds,
  onTogglePerson,
}: {
  payload: SequencePayload;
  preview: Preview | null;
  selectedPersonIds?: readonly string[];
  onTogglePerson?: (personId: string, checked: boolean) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { people, sequence_id } = payload;
  const selectable = selectedPersonIds !== undefined && onTogglePerson !== undefined;
  const firstOf = (address: string) =>
    preview?.messages.find(({ to, position }) => to === address && position === 1)?.planned_at ?? null;
  return (
    <Stack>
      <SectionHead
        index="02"
        title={t('approvalDetail.recipients.title', { count: people.length })}
        actions={
          <Link size="small" href={go.to('Leads', { sequence: sequence_id })}>
            {t('approvalDetail.recipients.open')}
          </Link>
        }
      />
      {selectable ? (
        <Note state="magenta" anchor="new-person-note">
          {t('approvalDetail.recipients.new_person_note')}
        </Note>
      ) : null}
      <Card label={t('approvalDetail.recipients.title', { count: people.length })} body="flush">
        <Table
          label={t('approvalDetail.recipients.title', { count: people.length })}
          rows={people}
          keyOf={({ person_id }) => person_id}
          anchorOf={({ person_id }) => `recipient-${person_id}`}
          columns={[
            ...(selectable
              ? [
                  {
                    key: 'include',
                    head: t('approvalDetail.recipients.include'),
                    cell: ({ person_id, name }: SequencePayload['people'][number]) => (
                      <Checkbox
                        label={name}
                        checked={selectedPersonIds.includes(person_id)}
                        onChange={(checked) => onTogglePerson(person_id, checked)}
                        anchor={`select-recipient-${person_id}`}
                      />
                    ),
                    share: 1.5,
                  },
                ]
              : []),
            {
              key: 'lead',
              head: t('approvalDetail.recipients.lead'),
              cell: ({ lead }) => <Text weight={600}>{lead.name}</Text>,
              text: ({ lead }) => lead.name,
              share: 2,
            },
            {
              key: 'person',
              head: t('approvalDetail.recipients.person'),
              cell: ({ name, address }) => (
                <Col gap={2}>
                  <Text>{name}</Text>
                  <Mono size="tiny" tone="faint">
                    {address}
                  </Mono>
                </Col>
              ),
              text: ({ name }) => name,
              share: 2,
            },
            {
              key: 'fact',
              head: t('approvalDetail.recipients.fact'),
              cell: ({ fact, personal_line }) => (
                <Col gap={2}>
                  <Text size="small">{fact?.claim ?? t('approvalDetail.recipients.no_fact')}</Text>
                  {fact === null ? null : (
                    <Mono size="tiny" tone="faint">
                      {fact.source_url}
                    </Mono>
                  )}
                  {personal_line === null ? null : (
                    <Text size="small" tone="dim">
                      {personal_line}
                    </Text>
                  )}
                </Col>
              ),
              text: ({ fact }) => fact?.claim ?? '',
              share: 4,
            },
            ...(preview === null
              ? []
              : [
                  {
                    key: 'first',
                    head: t('approvalDetail.recipients.first'),
                    cell: ({ address }: SequencePayload['people'][number]) => {
                      const at = firstOf(address);
                      return at === null ? t('approvalDetail.recipients.not_placed') : format.day(at);
                    },
                  },
                ]),
          ]}
        />
      </Card>
    </Stack>
  );
}

/** How many of the problems stand there at first: a fault of one text is there once for each recipient. */
const mostProblems = 3;

function Problems({ problems }: { problems: readonly string[] }) {
  const { t } = useWords();
  const [isWhole, setWhole] = useState(false);
  const shown = isWhole ? problems : problems.slice(0, mostProblems);
  if (problems.length === 0) return null;
  return (
    <Note
      state="foul"
      anchor="problems"
      title={t('approvalDetail.days.problems', { count: problems.length })}
      actions={
        shown.length === problems.length ? undefined : (
          <Button
            label={t('approvalDetail.days.all_problems')}
            size="small"
            anchor="all-problems"
            onPress={() => setWhole(true)}
          />
        )
      }
    >
      <Stack gap={4}>
        {shown.map((problem) => (
          <Text key={problem} size="small">
            {problem}
          </Text>
        ))}
        {shown.length === problems.length ? null : (
          <Text size="small" tone="dim">
            {t('approvalDetail.days.part', { shown: shown.length, of: problems.length })}
          </Text>
        )}
      </Stack>
    </Note>
  );
}

/** The plan as it would be if nobody replies: from the same calculation as the sender's. */
function EmailsADay({ preview }: { preview: Preview }) {
  const { t, format } = useWords();
  const { plan, expect, problems, message_count } = preview;
  const { days, cap_per_day, people_not_placed } = plan;
  const { width } = useTheme();
  const { clock } = useEngine();
  const busy = days.filter(({ sends }) => sends > 0);
  const [first] = busy;
  const last = busy.at(-1);
  return (
    <Card title={t('approvalDetail.days.title')}>
      <Stack gap={12}>
        <Chart
          label={
            first === undefined || last === undefined
              ? t('approvalDetail.days.none')
              : t('approvalDetail.days.says', {
                  count: Math.max(...busy.map(({ sends }) => sends)),
                  from: format.day(noonOf(first.day)),
                  to: format.day(noonOf(last.day)),
                })
          }
          // No phone screen draws it: there the sentence stands alone (18a section 5).
          form={width === 'phone' ? 'words' : 'drawing'}
          series={[
            {
              id: 'emails',
              label: t('approvalDetail.days.emails'),
              kind: 'bar',
              tone: 'ink',
              values: days.map(({ day, sends }) => ({ x: new Date(noonOf(day)).getTime(), y: sends })),
            },
          ]}
          x={{ format: (value) => format.day(new Date(value).toISOString()) }}
          y={{ format: (value) => format.number(value), whole: true, max: Math.max(1, cap_per_day) }}
          rules={[
            { at: cap_per_day, label: t('approvalDetail.days.cap', { count: cap_per_day }), tone: 'ours' },
          ]}
          words={{ at: t('approvalDetail.days.day'), gap: t('approvalDetail.days.none') }}
          none={{ says: t('approvalDetail.days.none'), why: t('approvalDetail.days.none_why') }}
          survey={{
            from: [{ source: t('approvalDetail.days.source'), date: format.day(clock.now().toISOString()) }],
          }}
          height={180}
          anchor="emails-a-day"
        />
        <Text size="small" tone="dim">
          {t('approvalDetail.days.most', { count: message_count })}
        </Text>
        {people_not_placed === 0 ? null : (
          <Note state="watch" title={t('approvalDetail.days.not_placed', { count: people_not_placed })} />
        )}
        <Problems problems={problems} />
        <Row wrap gap={8}>
          <Chip>{t('approvalDetail.days.expect')}</Chip>
          <Text size="small">
            {t('approvalDetail.days.replies', {
              least: expect.replies.least,
              most: expect.replies.most,
              interested: expect.interested,
            })}
          </Text>
        </Row>
        <Text size="tiny" tone="faint">
          {expect.based_on === 'vendor'
            ? t('approvalDetail.days.by_vendors')
            : t('approvalDetail.days.by_own', { count: expect.sequences })}
        </Text>
      </Stack>
    </Card>
  );
}

function WithPreview({
  payload,
  read,
  selectedPersonIds,
  onTogglePerson,
}: {
  payload: SequencePayload;
  read: Read<Preview>;
  selectedPersonIds?: readonly string[];
  onTogglePerson?: (personId: string, checked: boolean) => void;
}) {
  return (
    <>
      <Recipients
        payload={payload}
        preview={read.state === 'ready' ? read.data : null}
        {...(selectedPersonIds === undefined ? {} : { selectedPersonIds })}
        {...(onTogglePerson === undefined ? {} : { onTogglePerson })}
      />
      <Reading read={read}>{(preview) => <EmailsADay preview={preview} />}</Reading>
    </>
  );
}

export function Sequence({
  request,
  payload,
  selectedPersonIds,
  onTogglePerson,
}: {
  request: Request;
  payload: SequencePayload;
  selectedPersonIds?: readonly string[];
  onTogglePerson?: (personId: string, checked: boolean) => void;
}) {
  // Once it was decided, the plan of today is no longer the one that was asked for.
  const read = useRead(
    'outreach.sequence_preview',
    request.state === 'pending' ? { sequence_id: payload.sequence_id } : null,
    { events: ['sequence.*', 'mailbox.*'] },
  );
  return (
    <Stack>
      <Emails payload={payload} />
      <Stops rules={payload.stop_rules} />
      <WithPreview
        payload={payload}
        read={read}
        {...(selectedPersonIds === undefined ? {} : { selectedPersonIds })}
        {...(onTogglePerson === undefined ? {} : { onTogglePerson })}
      />
    </Stack>
  );
}
