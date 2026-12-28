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
import {
  Button,
  Card,
  Chip,
  Display,
  Drawer,
  Empty,
  Link,
  Note,
  Progress,
  Row,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import { View } from 'react-native';
import { findingResultWords, listingKindWords, listingStateWords } from './shared.tsx';

const { useRead, useReadPages, useAct, useGo } = screenHooks('AnswerSources');

const mechanismWords = {
  searched_and_cites_us: 'answerSources.mechanisms.searched_and_cites_us',
  searched_without_us: 'answerSources.mechanisms.searched_without_us',
  from_memory: 'answerSources.mechanisms.from_memory',
  not_known: 'answerSources.mechanisms.not_known',
} as const;

const mechanismNeedsWords = {
  searched_and_cites_us: 'answerSources.mechanisms.needs_searched',
  searched_without_us: 'answerSources.mechanisms.needs_searched',
  from_memory: 'answerSources.mechanisms.needs_memory',
  not_known: 'answerSources.mechanisms.needs_unknown',
} as const;

const crawlerCheckWords = {
  plain_answer: 'answerSources.crawlers.check_plain_answer',
  answer_crawlers: 'answerSources.crawlers.check_answer_crawlers',
  markdown_pages: 'answerSources.crawlers.check_markdown_pages',
  llms_txt: 'answerSources.crawlers.check_llms_txt',
  help_on_every_command: 'answerSources.crawlers.check_help_on_every_command',
  no_terminal: 'answerSources.crawlers.check_no_terminal',
  structured_data: 'answerSources.crawlers.check_structured_data',
  robots: 'answerSources.crawlers.check_robots',
  page_size: 'answerSources.crawlers.check_page_size',
} as const;

type CrawlerCheckKey = keyof typeof crawlerCheckWords;

const humanizeCheck = (raw: string): string => {
  const words = raw.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const knownCrawlers = [
  {
    id: 'googlebot',
    name: 'Googlebot',
    operatorKey: 'answerSources.crawlers.operator_google',
    training: false,
  },
  {
    id: 'bingbot',
    name: 'Bingbot',
    operatorKey: 'answerSources.crawlers.operator_microsoft',
    training: false,
  },
  {
    id: 'oai_searchbot',
    name: 'OAI-SearchBot',
    operatorKey: 'answerSources.crawlers.operator_openai',
    training: false,
  },
  {
    id: 'perplexitybot',
    name: 'PerplexityBot',
    operatorKey: 'answerSources.crawlers.operator_perplexity',
    training: false,
  },
  {
    id: 'claude_searchbot',
    name: 'Claude-SearchBot',
    operatorKey: 'answerSources.crawlers.operator_anthropic',
    training: false,
  },
  {
    id: 'chatgpt_user',
    name: 'ChatGPT-User',
    operatorKey: 'answerSources.crawlers.operator_openai',
    training: false,
  },
  { id: 'gptbot', name: 'GPTBot', operatorKey: 'answerSources.crawlers.operator_openai', training: true },
  {
    id: 'claudebot',
    name: 'ClaudeBot',
    operatorKey: 'answerSources.crawlers.operator_anthropic',
    training: true,
  },
  {
    id: 'google_extended',
    name: 'Google-Extended',
    operatorKey: 'answerSources.crawlers.operator_google',
    training: true,
  },
] as const;

function parseStoppedCrawler(
  findings: readonly { readonly check: string; readonly result: string; readonly what: string }[],
  name: string,
): { state: 'allowed' | 'blocked' | null; count: number | null } {
  const lower = name.toLowerCase();
  const stopped = findings.filter((f) => f.check === 'crawlers_stopped');
  for (const f of stopped) {
    if (!f.what.toLowerCase().includes(lower)) continue;
    const escaped = lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const countMatch = new RegExp(`${escaped}\\s*\\((\\d+)\\)`, 'i').exec(f.what);
    const visits = countMatch?.[1] !== undefined ? Number(countMatch[1]) : null;
    if (f.result === 'fail') return { state: 'blocked', count: visits };
    if (f.result === 'pass') return { state: 'allowed', count: visits };
  }
  return { state: null, count: null };
}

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
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  window: string;
  engine: string | null;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('answerSources.archived.about') : undefined;
  const { width } = useTheme();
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
  const twoDatesPattern = /^(\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)$/;
  const rangeMatch = twoDatesPattern.exec(window);
  const metricWindow = rangeMatch !== null ? `${rangeMatch[1]}_${rangeMatch[2]}` : window;
  const fetches = useRead(
    'metric.query',
    {
      product_id: productId,
      metrics: ['site.ai_fetches'],
      by: 'agent',
      window: metricWindow,
      limit: 50,
    },
    { events: ['round.*', 'connection.*'] },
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
                        disabled={isArchived}
                        reason={archivedReason}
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
            const perRow = width === 'phone' ? 1 : headline.mechanisms.length >= 2 ? 2 : 1;
            const rows = Array.from({ length: Math.ceil(headline.mechanisms.length / perRow) }, (_, idx) =>
              headline.mechanisms.slice(idx * perRow, idx * perRow + perRow),
            );
            return (
              <Stack gap={12}>
                {rows.map((rowItems, rowIndex) => (
                  <View
                    key={`mech-row-${rowIndex}`}
                    style={{ flexDirection: 'row', gap: 12, alignItems: 'stretch' }}
                  >
                    {rowItems.map((m) => {
                      const countText = t('answerSources.mechanisms.count', {
                        count: m.count,
                        base: format.number(m.base),
                      });
                      const valueText = m.value !== null ? format.percent(m.value) : countText;
                      return (
                        <View key={m.key} style={{ flex: 1, minWidth: 0 }}>
                          <Card level={3} body="tight">
                            <Stack gap={8}>
                              <Row justify="spread" wrap gap={8} align="center">
                                <Text weight={600}>{t(mechanismWords[m.key])}</Text>
                                <Display>{valueText}</Display>
                              </Row>
                              {m.value !== null && m.low !== null && m.high !== null ? (
                                <Sounding
                                  value={m.value}
                                  low={m.low}
                                  high={m.high}
                                  says={format.percent(m.value)}
                                  range={`${format.percent(m.low)}–${format.percent(m.high)}`}
                                  label={t(mechanismWords[m.key])}
                                />
                              ) : (
                                <Progress
                                  label={t(mechanismWords[m.key])}
                                  share={Math.max(0, Math.min(1, m.of_answers))}
                                  value={valueText}
                                  state={m.key === 'searched_and_cites_us' ? 'fair' : 'plain'}
                                />
                              )}
                              <Text size="small" face="mono" tone="dim">
                                {countText}
                              </Text>
                              <Text size="small" tone="dim">
                                {`${t('answerSources.mechanisms.needs_label')}: ${t(mechanismNeedsWords[m.key])}`}
                              </Text>
                            </Stack>
                          </Card>
                        </View>
                      );
                    })}
                    {perRow === 2 && rowItems.length === 1 ? <View style={{ flex: 1, minWidth: 0 }} /> : null}
                  </View>
                ))}
              </Stack>
            );
          }}
        </Reading>
      </Card>

      <Card level={2} title={t('answerSources.crawlers.title')}>
        <Stack gap={16}>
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
            {(items) => {
              const robotsFindings = items.filter((f) => f.check === 'robots');
              const fetchesByAgent = new Map<string, number>();
              if (fetches.state === 'ready') {
                for (const row of fetches.data.items) {
                  const agentName = row.dimensions.agent;
                  if (agentName !== undefined && row.value !== null) {
                    fetchesByAgent.set(agentName.toLowerCase(), row.value);
                  }
                }
              }
              const crawlerRows = knownCrawlers.map((crawler) => {
                const lowerName = crawler.name.toLowerCase();
                const robotsFinding =
                  robotsFindings.find((f) => f.what.toLowerCase().includes(lowerName)) ??
                  items.find(
                    (f) => f.check === 'answer_crawlers' && f.what.toLowerCase().includes(lowerName),
                  );
                const filterInfo = parseStoppedCrawler(items, crawler.name);
                const fetchedCount = fetchesByAgent.get(lowerName) ?? null;
                return {
                  ...crawler,
                  robotsState: robotsFinding?.result ?? null,
                  filterState: filterInfo.state,
                  visits: fetchedCount ?? filterInfo.count,
                };
              });
              return (
                <Stack gap={16}>
                  <Stack gap={8}>
                    <Text size="small" weight={600}>
                      {t('answerSources.crawlers.table_title')}
                    </Text>
                    <Table
                      label={t('answerSources.crawlers.table_title')}
                      rows={crawlerRows}
                      keyOf={(row) => row.id}
                      minWidth={620}
                      columns={[
                        {
                          key: 'crawler',
                          head: t('answerSources.crawlers.col_crawler'),
                          share: 1.4,
                          cell: (row) => (
                            <Row wrap gap={6} align="center">
                              <Text size="small" face="mono" weight={600}>
                                {row.name}
                              </Text>
                              {row.training ? (
                                <Chip state="plain">{t('answerSources.crawlers.training_tag')}</Chip>
                              ) : null}
                            </Row>
                          ),
                        },
                        {
                          key: 'operator',
                          head: t('answerSources.crawlers.col_operator'),
                          share: 1.1,
                          cell: (row) => t(row.operatorKey),
                        },
                        {
                          key: 'robots',
                          head: t('answerSources.crawlers.col_robots'),
                          share: 1.0,
                          cell: (row) =>
                            row.robotsState === 'pass' ? (
                              <Chip state="fair">{t('answerSources.crawlers.allowed')}</Chip>
                            ) : row.robotsState === 'fail' ? (
                              <Chip state="foul">{t('answerSources.crawlers.blocked')}</Chip>
                            ) : (
                              <Chip state="plain">{t('answerSources.crawlers.not_checked')}</Chip>
                            ),
                        },
                        {
                          key: 'filter',
                          head: t('answerSources.crawlers.col_filter'),
                          share: 1.1,
                          cell: (row) =>
                            row.filterState === 'allowed' ? (
                              <Chip state="fair">{t('answerSources.crawlers.allowed')}</Chip>
                            ) : row.filterState === 'blocked' ? (
                              <Chip state="foul">{t('answerSources.crawlers.blocked')}</Chip>
                            ) : (
                              <Text size="small" tone="faint">
                                {t('answerSources.crawlers.not_checked')}
                              </Text>
                            ),
                        },
                        {
                          key: 'visits',
                          head: t('answerSources.crawlers.col_visits'),
                          numeric: true,
                          share: 0.9,
                          cell: (row) =>
                            row.visits !== null ? (
                              <Text size="small" face="mono">
                                {format.number(row.visits)}
                              </Text>
                            ) : (
                              <Text size="small" tone="faint">
                                {t('answerSources.crawlers.visits_gap')}
                              </Text>
                            ),
                        },
                      ]}
                    />
                    <Note state="plain" title={t('answerSources.crawlers.training_note')} />
                    <Note state="plain" title={t('answerSources.notes.no_model_text')} />
                    <Note state="plain" title={t('answerSources.notes.llms_txt_dev_only')} />
                  </Stack>
                  <Table
                    label={t('answerSources.crawlers.title')}
                    rows={items}
                    keyOf={(row) => row.id}
                    anchorOf={(row) => `crawler-${row.id}`}
                    columns={[
                      {
                        key: 'check',
                        head: t('answerSources.crawlers.check'),
                        share: 1.4,
                        cell: (row) => {
                          const key =
                            row.check in crawlerCheckWords
                              ? crawlerCheckWords[row.check as CrawlerCheckKey]
                              : undefined;
                          return (
                            <Text size="small" weight={600}>
                              {key !== undefined ? t(key) : humanizeCheck(row.check)}
                            </Text>
                          );
                        },
                      },
                      {
                        key: 'result',
                        head: t('answerSources.crawlers.result'),
                        share: 0.9,
                        cell: (row) => (
                          <Chip
                            state={row.result === 'fail' ? 'foul' : row.result === 'pass' ? 'fair' : 'watch'}
                          >
                            {t(findingResultWords[row.result])}
                          </Chip>
                        ),
                      },
                      {
                        key: 'what',
                        head: t('answerSources.crawlers.what'),
                        share: 2.2,
                        cell: (row) => row.what,
                      },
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
              );
            }}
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
                          disabled={isArchived}
                          reason={archivedReason}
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
