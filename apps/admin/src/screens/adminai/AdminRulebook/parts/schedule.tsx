/** Schedule card, dated changes, due list (venue.due + venue.verify) and customer requests. */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Badge,
  Card,
  Chip,
  Col,
  Empty,
  HBar,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Segments,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import type { DatedChange, VenueRow } from './types.ts';

const { useReadPages, useAct, useParams, useGo } = screenHooks('AdminRulebook');

function CycleBreakdown({
  label,
  cycleRows,
  max,
}: {
  label: string;
  cycleRows: readonly VenueRow[];
  max: number;
}) {
  const { t, format } = useWords();
  const verified = cycleRows.filter((r) => r.verification.state === 'verified').length;
  const due = cycleRows.filter((r) => r.verification.state === 'due').length;
  const unverified = cycleRows.filter((r) => r.verification.state === 'unverified').length;
  return (
    <Stack gap={6}>
      <HBar label={label} share={cycleRows.length / max} value={format.number(cycleRows.length)} />
      <Row wrap gap={8}>
        <Chip state="fair">
          {`${t('adminRulebook.schedule.group_verified')}: ${format.number(verified)}`}
        </Chip>
        <Chip state="watch">{`${t('adminRulebook.schedule.group_due')}: ${format.number(due)}`}</Chip>
        <Chip state="foul">
          {`${t('adminRulebook.schedule.group_unverified')}: ${format.number(unverified)}`}
        </Chip>
      </Row>
    </Stack>
  );
}

export function ScheduleCard({ rows }: { rows: readonly VenueRow[] }) {
  const { t } = useWords();
  const cycle30 = rows.filter((r) => r.verification.every_days <= 30);
  const cycle90 = rows.filter((r) => r.verification.every_days > 30);
  const max = Math.max(1, rows.length);

  return (
    <Card
      title={t('adminRulebook.schedule.title')}
      note={t('adminRulebook.schedule.note')}
      level={3}
      anchor="schedule"
    >
      {rows.length === 0 ? (
        <Empty icon="calendar">{t('adminRulebook.schedule.chart_none')}</Empty>
      ) : (
        <Stack gap={16}>
          <CycleBreakdown label={t('adminRulebook.schedule.cycle_30')} cycleRows={cycle30} max={max} />
          <CycleBreakdown label={t('adminRulebook.schedule.cycle_90')} cycleRows={cycle90} max={max} />
        </Stack>
      )}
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
  const [verifiedCostMicros, setVerifiedCostMicros] = useState<number | null>(null);
  const due = useReadPages(
    'venue.due',
    { limit: 20 },
    { events: ['venue.check_due', 'venue.verified', 'venue.unverified', 'venue.provisional'] },
  );
  const verify = useAct('venue.verify', {
    refresh: ['venue.list', 'venue.due', 'venue.get'],
    onDone: (res) => setVerifiedCostMicros(res.cost_most_micros),
  });

  const badgeText = due.hasMore ? `${format.number(due.items.length)}+` : format.number(due.items.length);

  return (
    <Card
      title={t('adminRulebook.due.title')}
      level={3}
      anchor="due"
      actions={<Badge hot={due.items.length > 0}>{badgeText}</Badge>}
      footer={t('adminRulebook.due.footer')}
    >
      <Stack gap={12}>
        {verifiedCostMicros === null ? null : (
          <Note
            state="fair"
            told
            anchor="due-verified-note"
            title={t('adminRulebook.due.verify_done', { cost: format.money(verifiedCostMicros) })}
          />
        )}
        <ListReading read={due} empty={<Empty icon="shieldok">{t('adminRulebook.due.empty')}</Empty>}>
          {(rows) => (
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
                  />
                </ListRow>
              ))}
            </List>
          )}
        </ListReading>
      </Stack>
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
          <List label={t('adminRulebook.requests.title')}>
            {rows.map((row, idx) => {
              const wordDetails = row.details.filter((d) => d.has_words);
              const shownDetails = wordDetails.slice(0, 2);
              const hiddenCount = wordDetails.length - shownDetails.length;
              return (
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
                  <Stack gap={4}>
                    {shownDetails.map((d) => {
                      const match = requests.outside.find(
                        (o) => o.source === `venue_request:${d.id}` || o.from === `venue_request:${d.id}`,
                      );
                      return match === undefined ? null : <Outside key={d.id} text={match} short />;
                    })}
                    {hiddenCount > 0 ? (
                      <Text size="small" tone="faint">
                        {t('adminRulebook.requests.more_quotes', { count: hiddenCount })}
                      </Text>
                    ) : null}
                  </Stack>
                </ListRow>
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
