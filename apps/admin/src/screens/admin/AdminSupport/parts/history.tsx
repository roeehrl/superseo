/** Past and open "view as" sessions with filter and detail drawer. */
import { ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Empty,
  Link,
  Note,
  Row,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { ScreensOpened, SessionFacts } from './open.tsx';
import {
  filterWords,
  mainRoleWords,
  type SupportFilter,
  type ViewAsList,
  type ViewAsSession,
} from './support.ts';

const { useGo, useRead } = screenHooks('AdminSupport');

function formatDuration(t: ReturnType<typeof useWords>['t'], seconds: number): string {
  if (seconds < 60) return t('adminSupport.history.duration_seconds', { seconds });
  return t('adminSupport.history.duration_minutes', {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60,
  });
}

export function HistoryCard({
  list,
  filter,
  onFilter,
  selected,
}: {
  list: ReadPages<ViewAsList>;
  filter: SupportFilter;
  onFilter: (next: SupportFilter) => void;
  selected: string | null;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const counts = list.beside?.counts ?? null;

  return (
    <Card
      title={t('adminSupport.history.title')}
      level={2}
      body="flush"
      actions={
        <Segments
          label={t('adminSupport.filter.label')}
          value={filter}
          onChange={onFilter}
          options={(['all', 'read_only', 'with_writes'] as const).map((value) => ({
            value,
            label: t(filterWords[value]),
            count: counts === null ? undefined : format.number(counts[value]),
            anchor: `filter-${value}`,
          }))}
        />
      }
      footer={
        <Link href={go.to('AdminRecords', { part: 'viewas' })}>{t('adminSupport.history.records_link')}</Link>
      }
    >
      <ListReading
        read={list}
        empty={
          <Empty icon="clock">
            {t(filter === 'all' ? 'adminSupport.history.empty' : 'adminSupport.history.empty_filtered')}
          </Empty>
        }
      >
        {(sessions) => (
          <Table
            label={t('adminSupport.history.title')}
            rows={sessions}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `session-${id}`}
            selected={selected ?? undefined}
            minWidth={860}
            columns={[
              {
                key: 'started',
                head: t('adminSupport.history.started'),
                share: 1.05,
                cell: ({ started_at }) => (
                  <Text size="small" face="mono">
                    {format.dateTime(started_at)}
                  </Text>
                ),
              },
              {
                key: 'org',
                head: t('adminSupport.history.organization'),
                share: 1.35,
                text: ({ organization }) => organization.name,
                cell: (one) => (
                  <Col gap={2}>
                    <Text weight={600}>{one.organization.name}</Text>
                    <Text size="small" tone="faint">
                      {one.by.name}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'as',
                head: t('adminSupport.history.as'),
                cell: ({ reads_as }) => (
                  <Text size="small">
                    {reads_as.member === null
                      ? t(mainRoleWords[reads_as.role])
                      : t('adminSupport.open.as_member', {
                          member: reads_as.member.name,
                          role: t(mainRoleWords[reads_as.role]),
                        })}
                  </Text>
                ),
              },
              {
                key: 'reason',
                head: t('adminSupport.history.reason'),
                share: 1.8,
                cell: ({ reason }) => <Text size="small">{reason}</Text>,
              },
              {
                key: 'mode',
                head: t('adminSupport.history.mode'),
                cell: ({ writing }) => (
                  <Chip state={writing === null ? 'plain' : 'watch'}>
                    {t(
                      writing === null ? 'adminSupport.filter.read_only' : 'adminSupport.filter.with_writes',
                    )}
                  </Chip>
                ),
              },
              {
                key: 'length',
                head: t('adminSupport.history.length'),
                cell: ({ duration_seconds }) => (
                  <Text size="small" face="mono">
                    {formatDuration(t, duration_seconds)}
                  </Text>
                ),
              },
              {
                key: 'ended',
                head: t('adminSupport.history.ended'),
                cell: ({ is_open, how_ended }) =>
                  is_open ? (
                    <Chip state="magenta">{t('adminSupport.history.open_state')}</Chip>
                  ) : (
                    <Text size="small" tone="dim">
                      {t(
                        how_ended === 'by_hand'
                          ? 'adminSupport.history.by_hand'
                          : 'adminSupport.history.ran_out',
                      )}
                    </Text>
                  ),
              },
              {
                key: 'open',
                head: t('adminSupport.history.view'),
                quiet: true,
                cell: (one) => (
                  <Button
                    label={t('adminSupport.history.view')}
                    name={t('adminSupport.history.view_one', { org: one.organization.name })}
                    size="small"
                    href={go.to('AdminSupport', { session: one.id, filter })}
                  />
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

export function SessionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const read = useRead('support.view_as_list', { session_id: id, limit: 1 }, { events: [] });

  return (
    <Drawer
      open
      title={t('adminSupport.history.title')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="session-drawer"
    >
      <Reading read={read}>
        {(data) => {
          const found: ViewAsSession | undefined = data.items[0] ?? data.open.find((s) => s.id === id);
          if (found === undefined) return <Text>{t('adminSupport.history.gone')}</Text>;
          return (
            <Stack gap={16}>
              {found.is_open ? (
                <Note
                  state={found.writing === null ? 'magenta' : 'watch'}
                  title={t('adminSupport.history.open_state')}
                  anchor="drawer-open-note"
                >
                  <Text size="small">{t('adminSupport.history.open_note')}</Text>
                </Note>
              ) : null}
              <Row wrap gap={8}>
                <Chip state={found.writing === null ? 'plain' : 'watch'}>
                  {t(
                    found.writing === null
                      ? 'adminSupport.filter.read_only'
                      : 'adminSupport.filter.with_writes',
                  )}
                </Chip>
                <Text size="small" tone="dim">
                  {t('adminSupport.open.started_at', {
                    at: format.dateTime(found.started_at),
                    by: found.by.name,
                  })}
                </Text>
              </Row>
              <SessionFacts session={found} />
              <ScreensOpened session={found} />
            </Stack>
          );
        }}
      </Reading>
    </Drawer>
  );
}
