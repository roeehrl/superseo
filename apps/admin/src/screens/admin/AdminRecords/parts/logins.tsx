/** Agent logins across both servers, caller's own admin logins (with End), and connector calls. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type ReadPages, useReaches } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Empty, Link, Segments, Stack, Table, Text } from '@superseo/ui';
import {
  isUuid,
  loginLevelWords,
  loginStateWords,
  outcomeWords,
  type RecordsServer,
  serverWords,
} from './records.ts';

const { useReadPages, useAct, useGo } = screenHooks('AdminRecords');

function MyAdminLogins() {
  const { t, format } = useWords();
  const list = useReadPages('mcp.login_list', { limit: 25 }, { events: [] });
  const end = useAct('mcp.login_end', { refresh: ['mcp.login_list', 'audit.login_list'] });

  return (
    <Card title={t('adminRecords.logins.mine_title')} level={2} body="flush">
      <ActAnswer act={end} label={t('adminRecords.logins.end')} done={t('adminRecords.logins.ended')} />
      <ListReading read={list} empty={<Empty icon="key">{t('adminRecords.logins.mine_empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('adminRecords.logins.mine_title')}
            rows={items}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `login-${id}`}
            minWidth={680}
            columns={[
              {
                key: 'client',
                head: t('adminRecords.logins.client'),
                text: ({ client }) => client.name,
                cell: ({ client }) => <Text weight={600}>{client.name}</Text>,
              },
              {
                key: 'level',
                head: t('adminRecords.logins.level'),
                cell: ({ level }) => <Chip>{t(loginLevelWords[level])}</Chip>,
              },
              {
                key: 'expires',
                head: t('adminRecords.logins.expires'),
                cell: ({ expires_at }) => (
                  <Text size="small" face="mono">
                    {format.dateTime(expires_at)}
                  </Text>
                ),
              },
              {
                key: 'state',
                head: t('adminRecords.logins.state'),
                cell: ({ state }) => (
                  <Chip state={state === 'active' ? 'fair' : 'plain'}>{t(loginStateWords[state])}</Chip>
                ),
              },
              {
                key: 'end',
                head: t('adminRecords.logins.end'),
                quiet: true,
                cell: (one) =>
                  one.state === 'active' ? (
                    <ActButton
                      act={end}
                      input={{ login_id: one.id }}
                      label={t('adminRecords.logins.end')}
                      name={t('adminRecords.logins.end_one', { client: one.client.name })}
                      size="small"
                      kind="danger"
                      elsewhere
                      anchor={`end-login-${one.id}`}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

export function LoginsPart({
  calls,
  server,
  org,
  by,
  onServer,
}: {
  calls: ReadPages<DataOfCalls>;
  server: RecordsServer;
  org: string | null;
  by: string | null;
  onServer: (next: RecordsServer) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const isOwner = useReaches('owner');
  const validOrg = isUuid(org) ? org : undefined;
  const validBy = isUuid(by) ? by : undefined;
  const end = useAct('mcp.login_end', { refresh: ['mcp.login_list', 'audit.login_list'] });
  const logins = useReadPages(
    'audit.login_list',
    {
      limit: 25,
      ...(server === 'all' ? {} : { server }),
      ...(validOrg === undefined ? {} : { org_id: validOrg }),
      ...(validBy === undefined ? {} : { identity_id: validBy }),
    },
    { events: [] },
  );

  return (
    <Stack gap={16}>
      <MyAdminLogins />
      <Card
        title={t('adminRecords.logins.title')}
        note={t('adminRecords.logins.not_range_filtered')}
        level={2}
        body="flush"
        actions={
          <Segments
            label={t('adminRecords.server.label')}
            value={server}
            onChange={onServer}
            options={(['all', 'main', 'admin'] as const).map((value) => ({
              value,
              label: t(serverWords[value]),
              anchor: `server-${value}`,
            }))}
          />
        }
      >
        <ActAnswer act={end} label={t('adminRecords.logins.end')} done={t('adminRecords.logins.ended')} />
        <ListReading read={logins} empty={<Empty icon="key">{t('adminRecords.logins.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRecords.logins.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `platform-login-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'client',
                  head: t('adminRecords.logins.client'),
                  text: ({ client }) => client.name,
                  cell: ({ client }) => <Text weight={600}>{client.name}</Text>,
                },
                {
                  key: 'server',
                  head: t('adminRecords.logins.server'),
                  cell: ({ server: srv }) => <Chip>{t(serverWords[srv])}</Chip>,
                },
                {
                  key: 'level',
                  head: t('adminRecords.logins.level'),
                  cell: ({ level }) => <Chip>{t(loginLevelWords[level])}</Chip>,
                },
                {
                  key: 'org',
                  head: t('adminRecords.logins.org'),
                  cell: ({ organization }) =>
                    organization === null ? (
                      <Text size="small" tone="faint">
                        {t('adminRecords.audit.platform')}
                      </Text>
                    ) : (
                      <Link href={go.to('AdminCustomers', { org: organization.id })}>
                        {organization.name ?? organization.id}
                      </Link>
                    ),
                },
                {
                  key: 'expires',
                  head: t('adminRecords.logins.expires'),
                  cell: ({ expires_at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(expires_at)}
                    </Text>
                  ),
                },
                {
                  key: 'state',
                  head: t('adminRecords.logins.state'),
                  cell: ({ state }) => (
                    <Chip state={state === 'active' ? 'fair' : 'plain'}>{t(loginStateWords[state])}</Chip>
                  ),
                },
                {
                  key: 'end',
                  head: t('adminRecords.logins.end'),
                  quiet: true,
                  cell: (one) =>
                    one.state === 'active' && one.server === 'admin' ? (
                      <ActButton
                        act={end}
                        input={{ login_id: one.id }}
                        label={t('adminRecords.logins.end')}
                        name={t('adminRecords.logins.end_one', { client: one.client.name })}
                        size="small"
                        kind="danger"
                        elsewhere
                        disabled={!isOwner}
                        reason={isOwner ? undefined : t('adminRecords.logins.end_needs_owner')}
                        anchor={`end-platform-login-${one.id}`}
                      />
                    ) : null,
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
      <Card title={t('adminRecords.calls.title')} level={2} body="flush">
        <ListReading read={calls} empty={<Empty icon="list">{t('adminRecords.calls.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRecords.calls.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `row-${id}`}
              minWidth={760}
              columns={[
                {
                  key: 'when',
                  head: t('adminRecords.calls.when'),
                  cell: ({ at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(at)}
                    </Text>
                  ),
                },
                {
                  key: 'tool',
                  head: t('adminRecords.calls.tool'),
                  cell: ({ tool }) => (
                    <Col gap={2}>
                      <Text size="small" face="mono">
                        {tool}
                      </Text>
                    </Col>
                  ),
                },
                {
                  key: 'operation',
                  head: t('adminRecords.calls.operation'),
                  cell: ({ operation }) => (
                    <Text size="small" face="mono">
                      {operation}
                    </Text>
                  ),
                },
                {
                  key: 'server',
                  head: t('adminRecords.calls.server'),
                  cell: ({ server: srv }) => <Chip>{t(serverWords[srv])}</Chip>,
                },
                {
                  key: 'org',
                  head: t('adminRecords.calls.org'),
                  cell: ({ organization }) => (
                    <Text size="small" tone={organization === null ? 'faint' : 'ink'}>
                      {organization?.name ?? organization?.id ?? t('adminRecords.audit.platform')}
                    </Text>
                  ),
                },
                {
                  key: 'outcome',
                  head: t('adminRecords.calls.outcome'),
                  cell: ({ outcome }) => (
                    <Chip state={outcome === 'ok' ? 'fair' : outcome === 'refused' ? 'foul' : 'plain'}>
                      {t(outcomeWords[outcome])}
                    </Chip>
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
    </Stack>
  );
}

type DataOfCalls = import('@superseo/screens/define').DataOf<'admin', 'audit.call_list'>;
