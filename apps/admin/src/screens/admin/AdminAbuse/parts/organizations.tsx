/** The figures of everyone, and each organization's sending in counts. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { SourceMark } from '@superseo/screens/records';
import { Card, Chip, Col, Empty, Kpis, Link, Table, Text } from '@superseo/ui';
import { dot, type Everyone, type Health, type HealthList } from './abuse.ts';

const { useGo, useParams } = screenHooks('AdminAbuse');

/** A share beside its count: with few emails the count is what says something (04 section 6). */
export function useShare(): (share: number | null, sent: number) => string {
  const { t, format } = useWords();
  return (share, sent) =>
    share === null
      ? t('adminAbuse.share.none')
      : t('adminAbuse.share.of', { share: format.percent(share, 2), sent: format.number(sent) });
}

export function Figures({ list }: { list: Everyone }) {
  const { t, format } = useWords();
  const share = useShare();
  const { totals, read_at } = list;
  const { counts } = totals;
  return (
    <Kpis
      items={[
        {
          key: 'sent',
          label: t('adminAbuse.figure.sent'),
          value: format.number(counts.sent),
          source: (
            <SourceMark
              from={[
                {
                  source: t('adminAbuse.source.at', { at: format.dateTime(read_at) }),
                  through: null,
                },
              ]}
            />
          ),
          anchor: 'figure-sent',
        },
        {
          key: 'bounces',
          label: t('adminAbuse.figure.bounces'),
          value: format.number(counts.hard_bounces),
          source: share(counts.hard_bounce_share, counts.sent),
          anchor: 'figure-bounces',
        },
        {
          key: 'complaints',
          label: t('adminAbuse.figure.complaints'),
          value: format.number(counts.complaints),
          source: share(counts.complaint_share, counts.sent),
          anchor: 'figure-complaints',
        },
        {
          key: 'mailboxes',
          label: t('adminAbuse.figure.mailboxes'),
          value: format.number(totals.mailboxes_paused_themselves),
          unit: t('adminAbuse.figure.of', { all: format.number(totals.mailboxes) }),
          source: t('adminAbuse.figure.now'),
          anchor: 'figure-mailboxes',
        },
        {
          key: 'organizations',
          label: t('adminAbuse.figure.suspended'),
          value: format.number(totals.suspended),
          unit: t('adminAbuse.figure.of', { all: format.number(totals.organizations) }),
          source: t('adminAbuse.figure.sending_stopped', { count: totals.sending_stopped }),
          anchor: 'figure-suspended',
        },
      ]}
    />
  );
}

function State({ health }: { health: Health }) {
  const { t } = useWords();
  const { suspended, sending_stopped, flags, mailboxes } = health;
  const isWell = suspended === null && sending_stopped === null && flags.length === 0;
  return (
    <Col gap={4}>
      {suspended === null ? null : <Chip state="foul">{t('adminAbuse.suspend.is_suspended')}</Chip>}
      {sending_stopped === null ? null : <Chip state="foul">{t('adminAbuse.sending.is_stopped')}</Chip>}
      {flags.length === 0 ? null : (
        <Chip state="watch">{t('adminAbuse.flag.count_open', { count: flags.length })}</Chip>
      )}
      {isWell ? <Chip state="fair">{t('adminAbuse.list.well')}</Chip> : null}
      <Text size="small" tone="dim">
        {[
          t('adminAbuse.list.sending', { count: mailboxes.sending }),
          ...(mailboxes.paused_itself === 0
            ? []
            : [t('adminAbuse.list.paused', { count: mailboxes.paused_itself })]),
          ...(mailboxes.stopped_by_platform === 0
            ? []
            : [t('adminAbuse.list.stopped', { count: mailboxes.stopped_by_platform })]),
        ].join(dot)}
      </Text>
    </Col>
  );
}

export function Organizations({ list, chosen }: { list: ReadPages<HealthList>; chosen: string | null }) {
  const { t, format } = useWords();
  const share = useShare();
  const go = useGo();
  const [params] = useParams();
  return (
    <Card
      title={t('adminAbuse.list.title')}
      level={2}
      body="flush"
      note={t('adminAbuse.list.about')}
      anchor="organizations"
    >
      <ListReading
        read={list}
        empty={
          <Empty icon="building" anchor="no-organizations">
            {t('adminAbuse.list.none')}
          </Empty>
        }
      >
        {(organizations) => (
          <Table
            label={t('adminAbuse.list.title')}
            rows={organizations}
            keyOf={({ org_id }) => org_id}
            anchorOf={({ org_id }) => `org-${org_id}`}
            selected={chosen ?? undefined}
            minWidth={820}
            columns={[
              {
                key: 'name',
                head: t('adminAbuse.org'),
                share: 1.4,
                text: ({ org_name }) => org_name,
                cell: ({ org_id, org_name }) => (
                  <Link href={go.to('AdminAbuse', { org: org_id, range: params.range })} weight={600}>
                    {org_name}
                  </Link>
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
                numeric: true,
                text: ({ counts }) => format.number(counts.hard_bounces),
                cell: ({ counts }) => (
                  <Col gap={2}>
                    <Text size="control" face="mono" align="end">
                      {format.number(counts.hard_bounces)}
                    </Text>
                    <Text size="small" tone="dim" align="end">
                      {share(counts.hard_bounce_share, counts.sent)}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'complaints',
                head: t('adminAbuse.figure.complaints'),
                numeric: true,
                text: ({ counts }) => format.number(counts.complaints),
                cell: ({ counts }) => (
                  <Col gap={2}>
                    <Text size="control" face="mono" align="end">
                      {format.number(counts.complaints)}
                    </Text>
                    <Text size="small" tone="dim" align="end">
                      {share(counts.complaint_share, counts.sent)}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'other',
                head: t('adminAbuse.list.other'),
                numeric: true,
                cell: ({ outbound: { api, pull_request, browser } }) =>
                  format.number(api + pull_request + browser),
              },
              {
                key: 'state',
                head: t('adminAbuse.list.state'),
                share: 1.8,
                text: ({ flags }) => String(flags.length),
                cell: (health) => <State health={health} />,
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
