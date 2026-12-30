/** Sources table for Onboard2Learning (18a §7.3). */
import { ActButton, ListReading } from '@superseo/screens/answer';
import type { Act, ReadPages } from '@superseo/screens/data';
import { type DataOf, type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Empty, Link, Mono, Row, Table, Text } from '@superseo/ui';

const { useGo } = screenHooks('Onboard2Learning');

type SourcePage = DataOf<'main', 'source.list'>;

const routeKey = {
  api: 'onboard2Learning.sources.route.api',
  fetch: 'onboard2Learning.sources.route.fetch',
  github_app: 'onboard2Learning.sources.route.github_app',
  browser: 'onboard2Learning.sources.route.browser',
} as const;

const stateKey = {
  pending: 'onboard2Learning.sources.state.pending',
  reading: 'onboard2Learning.sources.state.reading',
  read: 'onboard2Learning.sources.state.read',
  failed: 'onboard2Learning.sources.state.failed',
  needs_sign_in: 'onboard2Learning.sources.state.needs_sign_in',
} as const;

const stateTone = {
  pending: 'plain',
  reading: 'sea',
  read: 'fair',
  failed: 'foul',
  needs_sign_in: 'watch',
} as const;

export function SourcesCard({
  productId,
  sources,
  learn,
  liveReadBySourceId,
}: {
  productId: string;
  sources: ReadPages<SourcePage>;
  learn: Act<DataOf<'main', 'product.learn'>, InputOf<'main', 'product.learn'>>;
  liveReadBySourceId?: ReadonlyMap<string, readonly string[]>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const accountsWay = go.way('Accounts');
  const accessLogWay = go.way('AccessLog');

  return (
    <Card
      title={t('onboard2Learning.sources.title')}
      level={2}
      note={t('onboard2Learning.sources.note')}
      body="flush"
      footer={
        <>
          <Col grow>
            <Text size="small" tone="dim">
              {t('onboard2Learning.sources.footer')}
            </Text>
          </Col>
          {accessLogWay.href !== undefined ? (
            <Link href={accessLogWay.href}>{t('onboard2Learning.sources.access_log')}</Link>
          ) : null}
        </>
      }
    >
      <ListReading read={sources} empty={<Empty icon="globe">{t('onboard2Learning.sources.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('onboard2Learning.sources.title')}
            rows={items}
            keyOf={(source) => source.id}
            anchorOf={(source) => `source-row-${source.id}`}
            minWidth={600}
            columns={[
              {
                key: 'source',
                head: t('onboard2Learning.sources.col.source'),
                share: 3,
                text: (source) => source.name,
                cell: (source) => {
                  const livePaths = liveReadBySourceId?.get(source.id) ?? [];
                  return (
                    <Col gap={2}>
                      <Mono size="small">{source.name}</Mono>
                      <Text size="tiny" tone="faint">
                        {source.what}
                      </Text>
                      {livePaths.length > 0 ? (
                        <Text size="tiny" tone="dim">
                          {livePaths.slice(0, 6).join(', ')}
                          {livePaths.length > 6 ? ` +${livePaths.length - 6}` : ''}
                        </Text>
                      ) : null}
                      {source.read_error !== null ? (
                        <Text size="tiny" tone="foul">
                          {source.read_error}
                        </Text>
                      ) : null}
                      {source.read_state === 'needs_sign_in' ? (
                        <Col gap={4}>
                          <Text size="tiny" tone="watch">
                            {t('onboard2Learning.sources.sign_in_needed')}
                          </Text>
                          <Button label={t('onboard2Learning.open_accounts')} size="small" {...accountsWay} />
                        </Col>
                      ) : null}
                    </Col>
                  );
                },
              },
              {
                key: 'route',
                head: t('onboard2Learning.sources.col.route'),
                share: 1.5,
                cell: (source) =>
                  source.read_route !== null
                    ? t(routeKey[source.read_route])
                    : t('onboard2Learning.sources.not_yet'),
              },
              {
                key: 'read',
                head: t('onboard2Learning.sources.col.read'),
                share: 1.5,
                cell: (source) => {
                  const count = Math.max(source.read_count, liveReadBySourceId?.get(source.id)?.length ?? 0);
                  return count > 0
                    ? t('onboard2Learning.sources.read_count', { count })
                    : t('onboard2Learning.sources.not_yet');
                },
              },
              {
                key: 'facts',
                head: t('onboard2Learning.sources.col.facts'),
                share: 1,
                numeric: true,
                cell: (source) => format.number(source.facts.proposed + source.facts.confirmed),
              },
              {
                key: 'state',
                head: t('onboard2Learning.sources.col.state'),
                share: 1.2,
                text: (source) => t(stateKey[source.read_state]),
                cell: (source) => (
                  <Col gap={4} align="start">
                    <Row gap={6} wrap align="center">
                      <Chip state={stateTone[source.read_state]}>{t(stateKey[source.read_state])}</Chip>
                      <ActButton
                        act={learn}
                        input={{ product_id: productId, source_id: source.id }}
                        label={t('onboard2Learning.sources.read_again')}
                        name={t('onboard2Learning.sources.read_again_one', { name: source.name })}
                        size="small"
                        kind="ghost"
                        icon="refresh"
                        anchor={`read-again-${source.id}`}
                        elsewhere
                      />
                    </Row>
                  </Col>
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
