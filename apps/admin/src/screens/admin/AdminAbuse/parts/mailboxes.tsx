/** The mailboxes by their labels: what each sent, what came back, how it stands, and the platform's stop on it. */
import { stateWord } from '@superseo/i18n';
import { useWhyNot } from '@superseo/screens/data';
import { useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Mono,
  Note,
  Row,
  Stack,
  type State,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { type Detail, dot, lineWords, type Mailbox } from './abuse.ts';
import { useShare } from './organizations.tsx';
import { MailboxStop } from './stops.tsx';

const colours = {
  connecting: 'plain',
  checks_failing: 'foul',
  ramping: 'fair',
  sending: 'fair',
  paused_itself: 'foul',
  paused: 'watch',
  reconnect_needed: 'watch',
  removed: 'plain',
} as const satisfies Record<Mailbox['state'], State>;

function Stands({ mailbox }: { mailbox: Mailbox }) {
  const { t, format, locale } = useWords();
  const { state, state_changed_at, stopped_by_platform: stop, held, against, self_pauses } = mailbox;
  const passed = against.filter((line) => line.state === 'passed').map(({ key }) => t(lineWords[key]));
  return (
    <Col gap={4}>
      <Chip state={colours[state]}>{stateWord(locale, 'mailboxes', state)}</Chip>
      <Text size="small" tone="dim">
        {[
          t('adminAbuse.stop.since', { at: format.dateTime(state_changed_at) }),
          t('adminAbuse.mailbox.self_pauses', { count: self_pauses }),
        ].join(dot)}
      </Text>
      {passed.length === 0 ? null : (
        <Text size="small" tone="foul">
          {t('adminAbuse.mailbox.passed', { lines: format.list(passed) })}
        </Text>
      )}
      {stop === null ? null : (
        <Col gap={2}>
          <Chip state="foul">{t('adminAbuse.mailbox.is_stopped')}</Chip>
          <Text size="small" tone="dim">
            {[
              stop.by === null
                ? t('adminAbuse.stop.since', { at: format.dateTime(stop.at) })
                : t('adminAbuse.stop.since_by', { at: format.dateTime(stop.at), name: stop.by }),
              stop.reason,
            ].join(dot)}
          </Text>
        </Col>
      )}
      {held.messages === 0 ? null : (
        <Text size="small" tone="watch">
          {t('adminAbuse.flag.held_mail', {
            messages: format.number(held.messages),
            sequences: format.number(held.sequences),
          })}
        </Text>
      )}
    </Col>
  );
}

function Volume({ volume, ceiling }: { volume: Mailbox['volume']; ceiling: number }) {
  const { t, format } = useWords();
  const { sent_today, cap_today, most_in_a_day, plan_limit, state } = volume;
  return (
    <Col gap={2}>
      <Text size="control" tone={state === 'passed' ? 'foul' : state === 'reached' ? 'watch' : 'ink'}>
        {t('adminAbuse.volume.today', { sent: format.number(sent_today), cap: format.number(cap_today) })}
      </Text>
      <Text size="small" tone="dim">
        {[
          t('adminAbuse.volume.most', { count: most_in_a_day }),
          t('adminAbuse.volume.ceiling', { cap: format.number(ceiling) }),
          plan_limit === null
            ? t('adminAbuse.volume.no_plan')
            : t('adminAbuse.volume.plan', { cap: format.number(plan_limit) }),
        ].join(dot)}
      </Text>
    </Col>
  );
}

export function Mailboxes({ detail }: { detail: Detail }) {
  const { t, format, locale } = useWords();
  const share = useShare();
  const [open, setOpen] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const whyStop = useWhyNot('abuse.mailbox_suspend');
  const whyLift = useWhyNot('abuse.mailbox_resume');
  const { mailbox_list, org_id, org_name } = detail;
  const opened = mailbox_list.find(({ id }) => id === open);
  // Two mailboxes may have one label, and an anchor stands for one row.
  const anchorOf = ({ id, label }: Mailbox) =>
    mailbox_list.filter((one) => one.label === label).length === 1
      ? `mailbox-${label}`
      : `mailbox-${label}-${id.slice(0, 8)}`;
  const stopButton = ({ id, label, state, stopped_by_platform }: Mailbox) => {
    const isStopped = stopped_by_platform !== null;
    const why = isStopped ? whyLift : whyStop;
    // One that was removed sends nothing any more, so there is only a stop to lift.
    if (state === 'removed' && !isStopped) return null;
    return (
      <Row>
        <Button
          label={t(isStopped ? 'adminAbuse.mailbox.lift' : 'adminAbuse.mailbox.stop')}
          name={t(isStopped ? 'adminAbuse.mailbox.lift_one' : 'adminAbuse.mailbox.stop_one', { label })}
          size="small"
          disabled={why !== null}
          reason={why ?? undefined}
          anchor={`stop-${id}`}
          onPress={() => {
            setTold(null);
            setOpen(id);
          }}
        />
      </Row>
    );
  };
  return (
    <Card
      title={t('adminAbuse.mailbox.title')}
      level={2}
      body="flush"
      note={t('adminAbuse.mailbox.about')}
      anchor="mailboxes"
    >
      <Stack gap={0}>
        {told === null ? null : (
          <Col pad={16}>
            <Note state="fair" title={told} told anchor="mailbox-told" />
          </Col>
        )}
        <Table
          label={t('adminAbuse.mailbox.title')}
          rows={mailbox_list}
          keyOf={({ id }) => id}
          anchorOf={anchorOf}
          minWidth={720}
          empty={<Empty icon="mail">{t('adminAbuse.against.no_mailbox')}</Empty>}
          columns={[
            {
              key: 'label',
              head: t('adminAbuse.mailbox.mailbox'),
              share: 1.2,
              text: ({ label }) => label,
              cell: ({ id, label, since, checked_at }) => (
                <Col gap={2}>
                  <Text weight={600}>{label}</Text>
                  <Mono size="small" tone="faint">
                    {id.slice(0, 8)}
                  </Mono>
                  <Text size="small" tone="dim">
                    {[
                      t('adminAbuse.mailbox.connected', { at: format.date(since) }),
                      checked_at === null
                        ? t('adminAbuse.mailbox.unchecked')
                        : t('adminAbuse.mailbox.checked', { at: format.dateTime(checked_at) }),
                    ].join(dot)}
                  </Text>
                </Col>
              ),
            },
            {
              key: 'sent',
              head: t('adminAbuse.figure.sent'),
              numeric: true,
              cell: ({ counts }) => format.number(counts.sent),
            },
            {
              key: 'bounces',
              head: t('adminAbuse.figure.bounces'),
              text: ({ counts }) => format.number(counts.hard_bounces),
              cell: ({ counts }) => (
                <Text size="control">
                  {[format.number(counts.hard_bounces), share(counts.hard_bounce_share, counts.sent)].join(
                    dot,
                  )}
                </Text>
              ),
            },
            {
              key: 'complaints',
              head: t('adminAbuse.figure.complaints'),
              text: ({ counts }) => format.number(counts.complaints),
              cell: ({ counts }) => (
                <Text size="control">
                  {[format.number(counts.complaints), share(counts.complaint_share, counts.sent)].join(dot)}
                </Text>
              ),
            },
            {
              key: 'volume',
              head: t('adminAbuse.volume.head'),
              share: 1.4,
              text: ({ volume }) => format.number(volume.sent_today),
              cell: ({ volume, cap_ceiling }) => <Volume volume={volume} ceiling={cap_ceiling} />,
            },
            {
              key: 'state',
              head: t('adminAbuse.list.state'),
              share: 1.7,
              text: ({ state }) => stateWord(locale, 'mailboxes', state),
              cell: (mailbox) => (
                <Col gap={8}>
                  <Stands mailbox={mailbox} />
                  {stopButton(mailbox)}
                </Col>
              ),
            },
          ]}
        />
      </Stack>
      {opened === undefined ? null : (
        <MailboxStop
          mailbox={{
            org: org_id,
            org_name,
            id: opened.id,
            label: opened.label,
            paused_itself: opened.state === 'paused_itself',
          }}
          on={opened.stopped_by_platform === null}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            setTold(
              opened.stopped_by_platform === null
                ? t('adminAbuse.mailbox.stopped', { label: opened.label })
                : t('adminAbuse.mailbox.lifted', { label: opened.label }),
            );
          }}
        />
      )}
    </Card>
  );
}
