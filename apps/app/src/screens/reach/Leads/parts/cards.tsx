/** The three bottom cards on Leads: How leads are found, Do-not-contact list, Outreach runs. */
import { ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { dayIn, midnightOf, plusDays, useStandingName } from '@superseo/screens/records';
import { Button, Card, Chip, Col, Cols, Empty, HBar, List, ListRow, Row, Stack, Text } from '@superseo/ui';
import { runStateWords, type SuppressionSource, sourceWords, suppressionSourceWords } from './shared.ts';

const { useRead, useReadPages, useGo } = screenHooks('Leads');

export function BottomCards({
  productId,
  audienceId,
  countsBySource,
  totalLeads,
  suppressions,
}: {
  productId: string | null;
  audienceId: string | null;
  countsBySource: Readonly<Record<keyof typeof sourceWords, number>> | null;
  totalLeads: number;
  suppressions: ReadPages<DataOf<'main', 'suppression.list'>>;
}) {
  const { t, format } = useWords();
  const { clock, platform } = useEngine();
  const go = useGo();
  const standingName = useStandingName();

  const weekStart = new Date(
    midnightOf(
      plusDays(dayIn(clock.now().getTime(), platform.device.timeZone), -6),
      platform.device.timeZone,
    ),
  ).toISOString();

  const audience = useRead('audience.get', audienceId === null ? null : { audience_id: audienceId }, {
    events: ['product.*', 'lead.*'],
  });
  const standings = useReadPages(
    'standing.list',
    {
      limit: 20,
      kinds: ['email_first'],
      states: ['active'],
      ...(productId === null ? {} : { product_id: productId }),
    },
    { events: ['standing.*'] },
  );
  const runs = useReadPages(
    'run.list',
    {
      limit: 5,
      agent_types: ['outreach'],
      started_after: weekStart,
      ...(productId === null ? {} : { product_id: productId }),
    },
    { events: ['run.*'] },
  );

  const dncCounts = suppressions.beside?.counts ?? null;
  const maxDnc = dncCounts === null ? 1 : Math.max(1, ...Object.values(dncCounts.by_source));

  return (
    <Cols min={280} gap={16}>
      <Card
        level={2}
        title={t('leads.how.title')}
        actions={<Chip state="fair">{t('leads.how.badge')}</Chip>}
        footer={t('leads.how.footer')}
      >
        <Stack gap={12}>
          {countsBySource === null ? null : (
            <Col gap={4}>
              {(Object.keys(sourceWords) as (keyof typeof sourceWords)[]).map((key) => {
                const value = countsBySource[key];
                if (value === 0) return null;
                return (
                  <HBar
                    key={key}
                    label={t(sourceWords[key])}
                    share={totalLeads > 0 ? value / totalLeads : 0}
                    value={format.number(value)}
                  />
                );
              })}
            </Col>
          )}
          <Text size="small" tone="dim">
            {t('leads.how.never')}
          </Text>
          {audienceId === null ? (
            <Text size="small" tone="faint">
              {t('leads.how.audience_none')}
            </Text>
          ) : (
            <Reading read={audience}>
              {(data) => (
                <Col gap={4}>
                  <Text weight={600}>{data.name}</Text>
                  <Text size="small" tone="dim">
                    {data.description}
                  </Text>
                  {data.traits.length > 0 ? (
                    <Text size="small">{t('leads.how.traits', { items: data.traits.join(', ') })}</Text>
                  ) : null}
                  {data.roles.length > 0 ? (
                    <Text size="small">{t('leads.how.roles', { items: data.roles.join(', ') })}</Text>
                  ) : null}
                  {data.disqualifiers.length > 0 ? (
                    <Text size="small">
                      {t('leads.how.disqualifiers', { items: data.disqualifiers.join(', ') })}
                    </Text>
                  ) : null}
                </Col>
              )}
            </Reading>
          )}
          <Col gap={4}>
            <Text size="small" tone="dim">
              {t('leads.how.standing_note')}
            </Text>
            <ListReading
              read={standings}
              empty={
                <Text size="small" tone="faint">
                  {t('leads.how.standing_none')}
                </Text>
              }
            >
              {(items) => (
                <List label={t('leads.how.standing_note')}>
                  {items.map((item, idx) => (
                    <ListRow
                      key={item.id}
                      title={standingName(item)}
                      meta={t('leads.how.standing_ends', { day: format.day(item.ends_at) })}
                      href={go.to('StandingApprovalDetail', { standing: item.id })}
                      last={idx === items.length - 1}
                    />
                  ))}
                </List>
              )}
            </ListReading>
          </Col>
        </Stack>
      </Card>

      <Card
        level={2}
        title={t('leads.dnc.title')}
        actions={
          <Button
            label={t('leads.dnc.open')}
            size="small"
            kind="ghost"
            iconEnd="right"
            href={go.to('Mailboxes', {})}
          />
        }
        footer={t('leads.dnc.footer')}
      >
        <ListReading read={suppressions} empty={null}>
          {() => null}
        </ListReading>
        {dncCounts === null ? null : (
          <Stack gap={12}>
            <Text>
              {t('leads.dnc.summary', {
                total: format.number(dncCounts.all),
                written: format.number(dncCounts.written_to),
              })}
            </Text>
            <Row wrap gap={16}>
              <Text size="small" tone="dim">
                {t('leads.dnc.addresses', { count: dncCounts.addresses })}
              </Text>
              <Text size="small" tone="dim">
                {t('leads.dnc.domains', { count: dncCounts.domains })}
              </Text>
            </Row>
            <Col gap={4}>
              {(Object.keys(suppressionSourceWords) as SuppressionSource[]).map((key) => {
                const value = dncCounts.by_source[key];
                return (
                  <HBar
                    key={key}
                    label={t(suppressionSourceWords[key])}
                    share={value / maxDnc}
                    value={format.number(value)}
                  />
                );
              })}
            </Col>
          </Stack>
        )}
      </Card>

      <Card
        level={2}
        title={t('leads.outreach.title')}
        body="flush"
        actions={
          <Button
            label={t('leads.outreach.open')}
            size="small"
            kind="ghost"
            iconEnd="right"
            href={go.to('Runs', {})}
          />
        }
      >
        <ListReading read={runs} empty={<Empty icon="bot">{t('leads.outreach.empty')}</Empty>}>
          {(items) => (
            <List label={t('leads.outreach.title')}>
              {items.map((run, idx) => (
                <ListRow
                  key={run.id}
                  title={run.what ?? run.agent_name}
                  meta={
                    <Row wrap gap={8}>
                      <Chip state={run.state === 'done' ? 'fair' : run.state === 'failed' ? 'foul' : 'sea'}>
                        {t(runStateWords[run.state])}
                      </Chip>
                      <Text size="small" tone="faint">
                        {format.day(run.created_at)}
                      </Text>
                      <Text size="small" face="mono">
                        {t('leads.outreach.cost', { cost: format.money(run.cost_micros) })}
                      </Text>
                    </Row>
                  }
                  href={go.to('RunDetail', { run: run.id })}
                  last={idx === items.length - 1}
                />
              ))}
            </List>
          )}
        </ListReading>
      </Card>
    </Cols>
  );
}
