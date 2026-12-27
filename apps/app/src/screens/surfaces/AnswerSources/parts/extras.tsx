/** Directory listings, crawlers audit, mechanisms, proposed plan items, and knowledge drawer. */
import {
  ActAnswer,
  ActButton,
  isHidden,
  LevelPlaceholder,
  ListReading,
  Reading,
} from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark } from '@superseo/screens/records';
import { Button, Card, Chip, Drawer, Empty, Link, Note, Row, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';
import { findingResultWords, listingKindWords, listingStateWords } from './shared.tsx';

const { useRead, useReadPages, useAct, useGo } = screenHooks('AnswerSources');

const mechanismWords = {
  searched_and_cites_us: 'answerSources.mechanisms.searched_and_cites_us',
  searched_without_us: 'answerSources.mechanisms.searched_without_us',
  from_memory: 'answerSources.mechanisms.from_memory',
  not_known: 'answerSources.mechanisms.not_known',
} as const;

function KnowledgeDrawer({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { t } = useWords();
  const detail = useRead('knowledge.get', { knowledge_item_id: itemId }, { events: ['knowledge.*'] });
  return (
    <Drawer
      open
      title={t('answerSources.knowledge.drawer_title')}
      closeLabel={t('answerSources.close')}
      onClose={onClose}
      anchor="knowledge-drawer"
    >
      <Reading read={detail}>
        {(data) => (
          <Stack gap={12}>
            {isHidden(data.title) ? (
              <LevelPlaceholder hidden={data.title} />
            ) : (
              <Text weight={600}>{data.title}</Text>
            )}
            {isHidden(data.summary) ? (
              <LevelPlaceholder hidden={data.summary} />
            ) : (
              <Text size="small" tone="dim">
                {data.summary}
              </Text>
            )}
            <Stack gap={4}>
              <Text weight={600}>{t('answerSources.knowledge.statement')}</Text>
              {isHidden(data.statement) ? (
                <LevelPlaceholder hidden={data.statement} />
              ) : (
                <Text size="small">{data.statement}</Text>
              )}
            </Stack>
            <Stack gap={4}>
              <Text weight={600}>{t('answerSources.knowledge.works_when')}</Text>
              {isHidden(data.works_when) ? (
                <LevelPlaceholder hidden={data.works_when} />
              ) : (
                <Text size="small">{data.works_when}</Text>
              )}
            </Stack>
            <Stack gap={4}>
              <Text weight={600}>{t('answerSources.knowledge.fails_when')}</Text>
              {isHidden(data.fails_when) ? (
                <LevelPlaceholder hidden={data.fails_when} />
              ) : (
                <Text size="small">{data.fails_when}</Text>
              )}
            </Stack>
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

export function SourcesExtras({
  productId,
  productKey,
  window,
  engine,
  onDone,
}: {
  productId: string;
  productKey: string;
  window: string;
  engine: string | null;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [knowledgeId, setKnowledgeId] = useState<string | null>(null);

  const listings = useReadPages(
    'venue.listing_list',
    { product_id: productId, limit: 50 },
    { events: ['venue.*', 'placement.*'] },
  );
  const share = useRead(
    'sample.share',
    {
      product_id: productId,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      by: 'engine',
    },
    { events: ['round.*'] },
  );
  const audit = useRead(
    'source.audit_get',
    { product_id: productId, engine: 'answers' },
    { events: ['run.*'] },
  );
  const findings = useReadPages(
    'source.finding_list',
    { product_id: productId, engine: 'answers', limit: 50 },
    { events: ['run.*'] },
  );
  const plan = useRead(
    'plan.get',
    { product_id: productId, surface: 'answers', states: ['proposed'] },
    { events: ['plan_item.*', 'decision.*'] },
  );

  const checkListing = useAct('venue.listing_check', {
    refresh: ['venue.listing_list'],
    onDone: () => onDone(t('answerSources.listings.checked')),
  });
  const acceptItem = useAct('plan.item_accept', {
    refresh: ['plan.get'],
    onDone: () => onDone(t('answerSources.plan.accepted')),
  });

  return (
    <Stack gap={16}>
      <Card level={2} title={t('answerSources.listings.title')}>
        <ActAnswer act={checkListing} label={t('answerSources.listings.check')} />
        <ListReading read={listings} empty={<Empty icon="list">{t('answerSources.listings.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('answerSources.listings.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `listing-${row.id}`}
                columns={[
                  {
                    key: 'venue',
                    head: t('answerSources.listings.venue'),
                    cell: (row) => (
                      <Stack gap={4}>
                        <Text weight={600}>{row.venue.name}</Text>
                        {row.facts.map((fact) => {
                          const out = listings.outside.find(
                            (o) => o.source === `venue_listing:${row.id}#${fact.field}`,
                          );
                          return (
                            <Row key={fact.field} wrap gap={6}>
                              <Chip
                                state={
                                  fact.against === 'agrees'
                                    ? 'fair'
                                    : fact.against === 'differs'
                                      ? 'foul'
                                      : 'plain'
                                }
                              >
                                {fact.against === 'agrees'
                                  ? t('answerSources.listings.agrees')
                                  : fact.against === 'differs'
                                    ? t('answerSources.listings.differs')
                                    : t('answerSources.listings.unknown')}
                              </Chip>
                              {out !== undefined ? (
                                <Outside text={out} short />
                              ) : (
                                <Text size="small">{fact.field}</Text>
                              )}
                            </Row>
                          );
                        })}
                      </Stack>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('answerSources.listings.kind'),
                    cell: (row) => t(listingKindWords[row.kind]),
                  },
                  {
                    key: 'state',
                    head: t('answerSources.listings.state'),
                    cell: (row) => <Chip state="plain">{t(listingStateWords[row.state])}</Chip>,
                  },
                  {
                    key: 'rule',
                    head: t('answerSources.listings.rule'),
                    cell: (row) => (
                      <Text size="small" tone="dim">
                        {row.rule ?? '—'}
                      </Text>
                    ),
                  },
                  {
                    key: 'actions',
                    head: t('answerSources.actions'),
                    quiet: true,
                    cell: (row) => (
                      <ActButton
                        act={checkListing}
                        input={{ listing_id: row.id }}
                        label={t('answerSources.listings.check')}
                        name={t('answerSources.listings.check_one', { name: row.venue.name })}
                        size="small"
                        elsewhere
                        anchor={`listing-check-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {listings.hasMore ? (
                <Button label={t('answerSources.show_more')} onPress={listings.more} anchor="listings-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card level={2} title={t('answerSources.mechanisms.title')}>
        <Reading read={share}>
          {(data) => {
            const headline = data.items.find((item) => item.engine === null) ?? data.items[0];
            if (headline === undefined || headline.mechanisms.length === 0) {
              return <Empty icon="sounding">{t('answerSources.mechanisms.empty')}</Empty>;
            }
            return (
              <Stack gap={8}>
                {headline.mechanisms.map((m) => (
                  <Row key={m.key} justify="spread" gap={12}>
                    <Text>{t(mechanismWords[m.key])}</Text>
                    <Text face="mono">{format.percent(m.of_answers)}</Text>
                  </Row>
                ))}
              </Stack>
            );
          }}
        </Reading>
      </Card>

      <Card level={2} title={t('answerSources.crawlers.title')}>
        <Stack gap={12}>
          <Reading read={audit}>
            {(data) =>
              data.audit !== null && data.audit.run_id !== null ? (
                <Row>
                  <Link href={go.to('RunDetail', { run: data.audit.run_id })}>
                    {t('answerSources.open_run')}
                  </Link>
                </Row>
              ) : null
            }
          </Reading>
          <ListReading
            read={findings}
            empty={<Empty icon="check">{t('answerSources.crawlers.empty')}</Empty>}
          >
            {(items) => (
              <Stack gap={8}>
                <Table
                  label={t('answerSources.crawlers.title')}
                  rows={items}
                  keyOf={(row) => row.id}
                  anchorOf={(row) => `crawler-${row.id}`}
                  columns={[
                    { key: 'check', head: t('answerSources.crawlers.check'), cell: (row) => row.check },
                    {
                      key: 'result',
                      head: t('answerSources.crawlers.result'),
                      cell: (row) => (
                        <Chip
                          state={row.result === 'fail' ? 'foul' : row.result === 'pass' ? 'fair' : 'watch'}
                        >
                          {t(findingResultWords[row.result])}
                        </Chip>
                      ),
                    },
                    { key: 'what', head: t('answerSources.crawlers.what'), cell: (row) => row.what },
                  ]}
                />
                {findings.hasMore ? (
                  <Button
                    label={t('answerSources.show_more')}
                    onPress={findings.more}
                    anchor="crawlers-more"
                  />
                ) : null}
              </Stack>
            )}
          </ListReading>
        </Stack>
      </Card>

      <Card
        level={2}
        title={t('answerSources.plan.title')}
        actions={
          <Button
            label={t('answerSources.open_plan')}
            size="small"
            kind="ghost"
            href={go.to('ProductPlan', { product: productKey })}
          />
        }
      >
        <ActAnswer act={acceptItem} label={t('answerSources.plan.accept')} />
        <Reading read={plan}>
          {(data) => (
            <Stack gap={16}>
              {data.items.length === 0 ? (
                <Empty icon="compass">{t('answerSources.plan.empty')}</Empty>
              ) : (
                <Stack gap={12}>
                  {data.items.map((item) => (
                    <Card key={item.id} level={3} body="tight" anchor={`task-${item.id}`} label={item.title}>
                      <Row justify="spread" wrap gap={12}>
                        <Stack gap={4}>
                          <Text weight={600}>{item.title}</Text>
                          <Text size="small" tone="dim">
                            {item.reason}
                          </Text>
                          <Row wrap gap={6}>
                            {item.route !== null ? <RouteMark route={item.route} /> : null}
                            {item.text_tier !== null ? <TierMark tier={item.text_tier} /> : null}
                            {item.knowledge_item_ids[0] !== undefined ? (
                              <Button
                                label={t('answerSources.plan.knowledge')}
                                size="small"
                                kind="ghost"
                                onPress={() => setKnowledgeId(item.knowledge_item_ids[0] ?? null)}
                                anchor={`knowledge-${item.id}`}
                              />
                            ) : null}
                          </Row>
                        </Stack>
                        <ActButton
                          act={acceptItem}
                          input={{ item_id: item.id }}
                          label={t('answerSources.plan.accept')}
                          name={t('answerSources.plan.accept_one', { title: item.title })}
                          size="small"
                          elsewhere
                          anchor={`accept-task-${item.id}`}
                        />
                      </Row>
                    </Card>
                  ))}
                </Stack>
              )}
              <Stack gap={8}>
                <Text weight={600}>{t('answerSources.plan.left_out_title')}</Text>
                {data.left_out.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('answerSources.plan.left_out_empty')}
                  </Text>
                ) : (
                  data.left_out.map((item) => (
                    <Note key={item.what} state="plain" title={item.what}>
                      <Text size="small" tone="dim">
                        {item.why}
                      </Text>
                    </Note>
                  ))
                )}
              </Stack>
            </Stack>
          )}
        </Reading>
      </Card>

      {knowledgeId === null ? null : (
        <KnowledgeDrawer itemId={knowledgeId} onClose={() => setKnowledgeId(null)} />
      )}
    </Stack>
  );
}
