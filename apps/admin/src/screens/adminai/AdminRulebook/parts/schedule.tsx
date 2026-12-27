/** Schedule card, dated changes, due list (venue.due + venue.verify) and customer requests. */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Badge,
  Button,
  Card,
  Chip,
  Col,
  Empty,
  HBar,
  Link,
  List,
  ListRow,
  Row,
  Segments,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import type { DatedChange, VenueRow } from './types.ts';

const { useReadPages, useAct, useParams, useGo } = screenHooks('AdminRulebook');

export function ScheduleCard({ rows }: { rows: readonly VenueRow[] }) {
  const { t, format } = useWords();
  const cycle30 = rows.filter((r) => r.verification.every_days <= 30);
  const cycle90 = rows.filter((r) => r.verification.every_days > 30);
  const verified = rows.filter((r) => r.verification.state === 'verified').length;
  const due = rows.filter((r) => r.verification.state === 'due').length;
  const unverified = rows.filter((r) => r.verification.state === 'unverified').length;
  const max = Math.max(1, rows.length);

  return (
    <Card
      title={t('adminRulebook.schedule.title')}
      note={t('adminRulebook.schedule.note')}
      level={3}
      anchor="schedule"
    >
      <Stack gap={12}>
        <HBar
          label={t('adminRulebook.schedule.cycle_30')}
          share={cycle30.length / max}
          value={format.number(cycle30.length)}
        />
        <HBar
          label={t('adminRulebook.schedule.cycle_90')}
          share={cycle90.length / max}
          value={format.number(cycle90.length)}
        />
        <Row wrap gap={12}>
          <Chip state="fair">
            {`${t('adminRulebook.schedule.group_verified')}: ${format.number(verified)}`}
          </Chip>
          <Chip state="watch">{`${t('adminRulebook.schedule.group_due')}: ${format.number(due)}`}</Chip>
          <Chip state="foul">
            {`${t('adminRulebook.schedule.group_unverified')}: ${format.number(unverified)}`}
          </Chip>
        </Row>
      </Stack>
    </Card>
  );
}

export function DatedChangesCard({ changes }: { changes: readonly DatedChange[] }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('adminRulebook.dated.title')}
      level={3}
      footer={
        <>
          <Text size="small" tone="dim">
            {t('adminRulebook.dated.footer')}
          </Text>
          <Link href={go.to('AdminKnowledge', { source: 'dated' })}>
            {t('adminRulebook.actions.knowledge')}
          </Link>
        </>
      }
    >
      {changes.length === 0 ? (
        <Empty icon="calendar">{t('adminRulebook.dated.empty')}</Empty>
      ) : (
        <List label={t('adminRulebook.dated.title')}>
          {changes.map((c, idx) => (
            <ListRow
              key={c.id}
              title={c.title}
              last={idx === changes.length - 1}
              meta={
                <Col gap={4}>
                  <Text size="small" tone="dim">
                    {c.summary}
                  </Text>
                  <Tag>{t('adminRulebook.dated.effective', { date: format.day(c.effective_on) })}</Tag>
                </Col>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}

export function DueCard() {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  const due = useReadPages(
    'venue.due',
    { limit: 20 },
    { events: ['venue.check_due', 'venue.verified', 'venue.unverified', 'venue.provisional'] },
  );
  const verify = useAct('venue.verify', {
    refresh: ['venue.list', 'venue.due', 'venue.get'],
  });

  return (
    <Card
      title={t('adminRulebook.due.title')}
      level={3}
      anchor="due"
      actions={<Badge hot={due.items.length > 0}>{format.number(due.items.length)}</Badge>}
      footer={t('adminRulebook.due.footer')}
    >
      <ListReading read={due} empty={<Empty icon="shieldok">{t('adminRulebook.due.empty')}</Empty>}>
        {(rows) => (
          <Stack gap={8}>
            <List label={t('adminRulebook.due.title')}>
              {rows.map((row, idx) => (
                <ListRow
                  key={row.id}
                  title={row.community ?? row.name}
                  last={idx === rows.length - 1}
                  onPress={() => setParams({ venue: row.id, change: null })}
                  meta={
                    <Row wrap gap={6}>
                      <Text size="small" tone="dim">
                        {row.verification.last_verified_at === null
                          ? t('adminRulebook.table.never_verified')
                          : format.date(row.verification.last_verified_at)}
                      </Text>
                      {row.is_overdue ? (
                        <Chip state="foul">{t('adminRulebook.due.overdue_tag')}</Chip>
                      ) : (
                        <Chip state="watch">{t('adminRulebook.state.due')}</Chip>
                      )}
                    </Row>
                  }
                >
                  <ActButton
                    act={verify}
                    input={{ venue_id: row.id }}
                    label={t('adminRulebook.due.verify')}
                    name={t('adminRulebook.due.verify_one', { name: row.community ?? row.name })}
                    icon="refresh"
                    size="small"
                    anchor={`verify-${row.id}`}
                    done={t('adminRulebook.due.verify_done', { cost: '—' })}
                  />
                </ListRow>
              ))}
            </List>
            {due.hasMore ? (
              <Button label={t('adminRulebook.due.show_more')} size="small" onPress={() => due.more()} />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}

export function RequestsCard() {
  const { t } = useWords();
  const [kind, setKind] = useState<'add' | 'report'>('add');
  const requests = useReadPages(
    'venue.request_list',
    { kind, state: 'asked', limit: 10 },
    { events: ['venue.changed', 'venue.verified'] },
  );

  return (
    <Card
      title={t('adminRulebook.requests.title')}
      level={3}
      anchor="customer-requests"
      actions={
        <Segments
          label={t('adminRulebook.requests.kind_label')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'add', label: t('adminRulebook.requests.kind_add'), anchor: 'req-kind-add' },
            { value: 'report', label: t('adminRulebook.requests.kind_report'), anchor: 'req-kind-report' },
          ]}
        />
      }
    >
      <ListReading
        read={requests}
        empty={
          <Empty icon="inbox">
            {kind === 'add'
              ? t('adminRulebook.requests.empty_add')
              : t('adminRulebook.requests.empty_report')}
          </Empty>
        }
      >
        {(rows) => (
          <Stack gap={8}>
            <List label={t('adminRulebook.requests.title')}>
              {rows.map((row, idx) => (
                <ListRow
                  key={row.id}
                  title={row.name}
                  last={idx === rows.length - 1}
                  meta={
                    <Row wrap gap={6}>
                      {row.url === null ? null : (
                        <Text size="small" tone="dim">
                          {row.url}
                        </Text>
                      )}
                      <Tag>
                        {t('adminRulebook.requests.counts', {
                          count: row.requests,
                          orgs: row.organizations,
                          requests: row.requests,
                        })}
                      </Tag>
                    </Row>
                  }
                >
                  {row.details
                    .filter((d) => d.has_words)
                    .slice(0, 2)
                    .map((d) => {
                      const match = requests.outside.find(
                        (o) => o.source === `venue_request:${d.id}` || o.from === `venue_request:${d.id}`,
                      );
                      return match === undefined ? null : <Outside key={d.id} text={match} short />;
                    })}
                </ListRow>
              ))}
            </List>
            {requests.hasMore ? (
              <Button
                label={t('adminRulebook.requests.show_more')}
                size="small"
                onPress={() => requests.more()}
              />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}
