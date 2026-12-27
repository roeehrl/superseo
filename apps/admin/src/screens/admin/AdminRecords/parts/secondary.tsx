/** Admin approval requests and "view as" sessions tabs inside AdminRecords. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Empty, Link, Note, Table, Text } from '@superseo/ui';
import { isUuid, requestStateWords } from './records.ts';

const { useReadPages, useGo } = screenHooks('AdminRecords');

export function RequestsPart({ org }: { org: string | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const validOrg = isUuid(org) ? org : undefined;
  const list = useReadPages(
    'approval.list',
    { limit: 25, ...(validOrg === undefined ? {} : { org_id: validOrg }) },
    { events: [] },
  );

  return (
    <Card title={t('adminRecords.requests.title')} level={2} body="flush">
      <ListReading read={list} empty={<Empty icon="check">{t('adminRecords.requests.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('adminRecords.requests.title')}
            rows={items}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `row-${id}`}
            minWidth={780}
            columns={[
              {
                key: 'asked',
                head: t('adminRecords.requests.asked'),
                cell: ({ asked_at }) => (
                  <Text size="small" face="mono">
                    {format.dateTime(asked_at)}
                  </Text>
                ),
              },
              {
                key: 'operation',
                head: t('adminRecords.requests.operation'),
                cell: ({ operation }) => (
                  <Text size="small" face="mono">
                    {operation}
                  </Text>
                ),
              },
              {
                key: 'org',
                head: t('adminRecords.requests.org'),
                cell: ({ organization }) =>
                  organization === null ? (
                    <Text size="small" tone="faint">
                      {t('adminRecords.audit.platform')}
                    </Text>
                  ) : organization.id === null ? (
                    <Text size="small">{organization.name}</Text>
                  ) : (
                    <Link href={go.to('AdminCustomers', { org: organization.id })}>{organization.name}</Link>
                  ),
              },
              {
                key: 'by',
                head: t('adminRecords.requests.by'),
                cell: ({ asked_by }) => <Text size="small">{asked_by.name}</Text>,
              },
              {
                key: 'reason',
                head: t('adminRecords.requests.reason'),
                share: 1.5,
                cell: ({ reason }) => <Text size="small">{reason}</Text>,
              },
              {
                key: 'state',
                head: t('adminRecords.requests.state'),
                cell: ({ state }) => (
                  <Chip
                    state={
                      state === 'pending'
                        ? 'magenta'
                        : state === 'approved' || state === 'used'
                          ? 'fair'
                          : 'plain'
                    }
                  >
                    {t(requestStateWords[state])}
                  </Chip>
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

export function ViewAsPart({
  list,
  isAdmin,
}: {
  list: ReadPages<import('@superseo/screens/define').DataOf<'admin', 'support.view_as_list'>>;
  isAdmin: boolean;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const supportWay = go.way('AdminSupport', {});

  return (
    <Card
      title={t('adminRecords.viewas.title')}
      level={2}
      body="flush"
      footer={
        supportWay.disabled ? (
          <Text size="small" tone="faint">
            {supportWay.reason}
          </Text>
        ) : (
          <Link href={supportWay.href}>{t('adminRecords.viewas.open_support')}</Link>
        )
      }
    >
      {!isAdmin ? (
        <Col pad={16}>
          <Note state="plain" title={t('adminRecords.viewas.needs_admin')} anchor="viewas-needs-admin" />
        </Col>
      ) : (
        <ListReading read={list} empty={<Empty icon="eye">{t('adminRecords.viewas.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRecords.viewas.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `row-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'started',
                  head: t('adminRecords.viewas.started'),
                  cell: ({ started_at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(started_at)}
                    </Text>
                  ),
                },
                {
                  key: 'org',
                  head: t('adminRecords.viewas.org'),
                  text: ({ organization }) => organization.name,
                  cell: ({ organization }) =>
                    organization.id === null ? (
                      <Text weight={600}>{organization.name}</Text>
                    ) : (
                      <Link href={go.to('AdminCustomers', { org: organization.id })}>
                        {organization.name}
                      </Link>
                    ),
                },
                {
                  key: 'by',
                  head: t('adminRecords.viewas.by'),
                  cell: ({ by }) => <Text size="small">{by.name}</Text>,
                },
                {
                  key: 'reason',
                  head: t('adminRecords.viewas.reason'),
                  share: 1.8,
                  cell: ({ reason }) => <Text size="small">{reason}</Text>,
                },
                {
                  key: 'mode',
                  head: t('adminRecords.viewas.mode'),
                  cell: ({ writing }) => (
                    <Chip state={writing === null ? 'plain' : 'watch'}>
                      {t(
                        writing === null
                          ? 'adminRecords.viewas.read_only'
                          : 'adminRecords.viewas.with_writes',
                      )}
                    </Chip>
                  ),
                },
                {
                  key: 'state',
                  head: t('adminRecords.viewas.state'),
                  cell: ({ is_open }) => (
                    <Chip state={is_open ? 'magenta' : 'plain'}>
                      {t(is_open ? 'adminRecords.viewas.open' : 'adminRecords.viewas.ended')}
                    </Chip>
                  ),
                },
                {
                  key: 'open',
                  head: t('adminRecords.releases.view'),
                  quiet: true,
                  cell: (one) => (
                    <Button
                      label={t('adminRecords.releases.view')}
                      size="small"
                      disabled={supportWay.disabled}
                      reason={supportWay.reason}
                      href={go.to('AdminSupport', { session: one.id })}
                    />
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      )}
    </Card>
  );
}
