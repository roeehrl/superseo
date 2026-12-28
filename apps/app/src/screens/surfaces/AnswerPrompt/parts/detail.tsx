/** Single prompt view: run grid, two answers side by side, cited sources, range counts, all answers drawer. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Chip, Drawer, Empty, Progress, Row, Stack, Table, Text, useTheme } from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import { View } from 'react-native';

const { useRead, useReadPages, useAct, useGo } = screenHooks('AnswerPrompt');

type SampleState = DataOf<'main', 'sample.list'>['items'][number]['state'];
type CitedSourceKind = DataOf<'main', 'sample.source_list'>['items'][number]['kind'];
type MentionStance = DataOf<'main', 'sample.get'>['mentions'][number]['stance'];

const sampleStateWords = {
  planned: 'answerPrompt.sample_state.planned',
  ok: 'answerPrompt.sample_state.ok',
  retrying: 'answerPrompt.sample_state.retrying',
  failed: 'answerPrompt.sample_state.failed',
} as const satisfies Record<SampleState, string>;

const sourceKindWords = {
  own_page: 'answerPrompt.cited.kind_own_page',
  review_directory: 'answerPrompt.cited.kind_review_directory',
  community_thread: 'answerPrompt.cited.kind_community_thread',
  comparison_article: 'answerPrompt.cited.kind_comparison_article',
  list_article: 'answerPrompt.cited.kind_list_article',
  news: 'answerPrompt.cited.kind_news',
  documentation: 'answerPrompt.cited.kind_documentation',
  video: 'answerPrompt.cited.kind_video',
  store_page: 'answerPrompt.cited.kind_store_page',
  other_product: 'answerPrompt.cited.kind_other_product',
  other: 'answerPrompt.cited.kind_other',
} as const satisfies Record<CitedSourceKind, string>;

const stanceWords = {
  recommended: 'answerPrompt.answers.stance_recommended',
  listed: 'answerPrompt.answers.stance_listed',
  in_passing: 'answerPrompt.answers.stance_in_passing',
  advised_against: 'answerPrompt.answers.stance_advised_against',
} as const satisfies Record<MentionStance, string>;

function AllAnswersDrawer({ promptId, onClose }: { promptId: string; onClose: () => void }) {
  const { t, format } = useWords();
  const list = useReadPages('sample.list', { prompt_id: promptId, limit: 50 }, { events: ['round.*'] });
  return (
    <Drawer
      open
      title={t('answerPrompt.all_answers_drawer')}
      closeLabel={t('answerPrompt.close')}
      onClose={onClose}
      anchor="all-answers-drawer"
    >
      <ListReading read={list} empty={<Empty icon="chat">{t('answerPrompt.all_answers_empty')}</Empty>}>
        {(items) => (
          <Stack gap={8}>
            <Table
              label={t('answerPrompt.all_answers_drawer')}
              rows={items}
              keyOf={(row) => row.id}
              columns={[
                { key: 'engine', head: t('answerPrompt.grid.engine'), cell: (row) => row.engine_name },
                {
                  key: 'asked',
                  head: t('answerPrompt.grid.runs'),
                  cell: (row) => (row.asked_at !== null ? format.dateTime(row.asked_at) : '—'),
                },
                {
                  key: 'state',
                  head: t('answerPrompt.set.col_state'),
                  cell: (row) => <Chip state="plain">{t(sampleStateWords[row.state])}</Chip>,
                },
                {
                  key: 'named',
                  head: t('answerPrompt.cited.us'),
                  cell: (row) =>
                    row.answer?.named === true
                      ? t('answerPrompt.cited.yes')
                      : row.answer?.named === false
                        ? t('answerPrompt.cited.no')
                        : t('answerPrompt.cited.unknown'),
                },
              ]}
            />
            {list.hasMore ? (
              <Button label={t('answerPrompt.show_more')} onPress={list.more} anchor="all-answers-more" />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Drawer>
  );
}

function SampleCard({ sampleId }: { sampleId: string }) {
  const { t, format } = useWords();
  const sample = useRead('sample.get', { sample_id: sampleId }, { events: ['round.*'] });
  return (
    <Card level={3} anchor={`answer-${sampleId}`} label={t('answerPrompt.answers.title')}>
      <Reading read={sample}>
        {(data) => {
          const text = sample.outside.find((o) => o.source === `sample:${data.sample.id}`);
          return (
            <Stack gap={8}>
              <Row wrap gap={8}>
                <Chip state="plain">{data.sample.engine_name}</Chip>
                {data.sample.asked_at !== null ? (
                  <Text size="small" tone="dim">
                    {format.dateTime(data.sample.asked_at)}
                  </Text>
                ) : null}
                {data.sample.answer?.is_extra ? (
                  <Chip state="watch">{t('answerPrompt.grid.extra')}</Chip>
                ) : null}
                <Text size="small" tone="dim">
                  {t('answerPrompt.answers.sources_count', { count: data.sources.length })}
                </Text>
              </Row>
              {data.mentions.length > 0 ? (
                <Stack gap={4}>
                  <Text size="small" weight={600}>
                    {t('answerPrompt.answers.mentions', { count: data.mentions.length })}
                  </Text>
                  <Row wrap gap={6}>
                    {data.mentions.map((mention) => (
                      <Chip
                        key={mention.id}
                        state={mention.is_ours ? 'fair' : mention.is_competitor ? 'watch' : 'plain'}
                      >
                        {`${mention.order}. ${mention.name} · ${t(stanceWords[mention.stance])}`}
                      </Chip>
                    ))}
                  </Row>
                </Stack>
              ) : null}
              {data.text === 'missing' ? (
                <Text size="small" tone="dim">
                  {t('answerPrompt.answers.missing')}
                </Text>
              ) : text !== undefined ? (
                <Outside text={text} />
              ) : (
                <Text size="small" tone="faint">
                  {t('answerPrompt.answers.empty')}
                </Text>
              )}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}

export function PromptDetail({
  productId,
  productKey,
  promptId,
  window,
  onDone,
}: {
  productId: string;
  productKey: string;
  promptId: string;
  window: string;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const go = useGo();
  const [showAll, setShowAll] = useState(false);

  const detail = useRead(
    'sample.prompt_get',
    { prompt_id: promptId, window: window as '28d' },
    { events: ['round.*'] },
  );
  const sources = useReadPages(
    'sample.source_list',
    { product_id: productId, prompt_id: promptId, window: window as '28d', limit: 20 },
    { events: ['round.*'] },
  );
  const share = useRead(
    'sample.share',
    { product_id: productId, prompt_id: promptId, window: window as '28d', by: 'prompt' },
    { events: ['round.*'] },
  );
  const rerunAct = useAct('sample.run', {
    refresh: ['sample.prompt_get', 'sample.list', 'sample.share'],
    onDone: () => onDone(t('answerPrompt.rerun_started')),
  });

  return (
    <Stack gap={16}>
      <Reading read={detail}>
        {(data) => {
          const okRuns = data.engines.flatMap((engine) => engine.runs).filter((run) => run.state === 'ok');
          const twoRuns = okRuns.slice(0, 2);
          const sampleIds = twoRuns.map((run) => run.sample_id);
          const firstNames = twoRuns[0]?.names.map((n) => n.name).join('|') ?? '';
          const secondNames = twoRuns[1]?.names.map((n) => n.name).join('|') ?? '';

          return (
            <Stack gap={16}>
              <Card
                level={2}
                title={t('answerPrompt.grid.title')}
                anchor="grid"
                actions={
                  <Row wrap gap={8}>
                    <Button
                      label={t('answerPrompt.all_answers')}
                      size="small"
                      onPress={() => setShowAll(true)}
                      anchor="open-all-answers"
                    />
                    <ActButton
                      act={rerunAct}
                      input={{ product_id: productId, prompt_id: promptId }}
                      label={t('answerPrompt.rerun_cost', {
                        cost: format.money(data.rerun_cost_micros),
                      })}
                      size="small"
                      kind="ink"
                      elsewhere
                      anchor="rerun-prompt"
                    />
                  </Row>
                }
              >
                <ActAnswer act={rerunAct} label={t('answerPrompt.rerun')} />
                {data.engines.length === 0 ? (
                  <Empty icon="sounding">{t('answerPrompt.grid.empty')}</Empty>
                ) : (
                  <Table
                    label={t('answerPrompt.grid.title')}
                    rows={data.engines}
                    keyOf={(e) => `${e.engine}-${e.interface}`}
                    columns={[
                      {
                        key: 'engine',
                        head: t('answerPrompt.grid.engine'),
                        cell: (e) => (
                          <Row wrap gap={6}>
                            <Text weight={600}>{e.name}</Text>
                            {e.interface === 'api' ? (
                              <Chip state="plain">{t('answerPrompt.grid.api')}</Chip>
                            ) : null}
                          </Row>
                        ),
                      },
                      {
                        key: 'runs',
                        head: t('answerPrompt.grid.runs'),
                        cell: (e) => (
                          <Row wrap gap={6}>
                            {e.runs.map((run) => {
                              const label =
                                run.state === 'failed'
                                  ? t('answerPrompt.grid.cell_failed')
                                  : run.state === 'planned'
                                    ? t('answerPrompt.grid.cell_planned')
                                    : run.state === 'retrying'
                                      ? t('answerPrompt.grid.cell_retrying')
                                      : run.named_first
                                        ? t('answerPrompt.grid.cell_named_first')
                                        : run.named
                                          ? t('answerPrompt.grid.cell_named')
                                          : t('answerPrompt.grid.cell_absent');
                              const state =
                                run.state === 'failed'
                                  ? 'foul'
                                  : run.named_first
                                    ? 'fair'
                                    : run.named
                                      ? 'sea'
                                      : 'plain';
                              return (
                                <Stack key={run.sample_id} gap={2}>
                                  <Row wrap gap={4}>
                                    <Chip state={state} anchor={`run-${run.sample_id}`}>
                                      {label}
                                    </Chip>
                                    {run.is_extra ? (
                                      <Chip state="watch">{t('answerPrompt.grid.extra')}</Chip>
                                    ) : null}
                                  </Row>
                                  {run.state === 'failed' && run.failed_reason !== null ? (
                                    <Text size="small" tone="dim">
                                      {run.failed_reason}
                                    </Text>
                                  ) : null}
                                </Stack>
                              );
                            })}
                          </Row>
                        ),
                      },
                      {
                        key: 'share',
                        head: t('answerPrompt.grid.share'),
                        numeric: true,
                        cell: (e) =>
                          e.value !== null
                            ? format.percent(e.value)
                            : `${format.number(e.named)} / ${format.number(e.answers)}`,
                      },
                    ]}
                  />
                )}
              </Card>

              <Card level={2} title={t('answerPrompt.answers.title')}>
                {sampleIds.length === 0 ? (
                  <Empty icon="chat">{t('answerPrompt.answers.empty')}</Empty>
                ) : (
                  <Stack gap={12}>
                    {twoRuns.length === 2 ? (
                      <Stack gap={4}>
                        <Text size="small" weight={600}>
                          {t('answerPrompt.answers.diff_title')}
                        </Text>
                        <Text size="small" tone="dim">
                          {firstNames === secondNames
                            ? t('answerPrompt.answers.diff_same')
                            : t('answerPrompt.answers.diff_names')}
                        </Text>
                      </Stack>
                    ) : null}
                    <View
                      style={{
                        flexDirection: width === 'phone' ? 'column' : 'row',
                        gap: 12,
                        alignItems: 'stretch',
                      }}
                    >
                      {sampleIds.map((id) => (
                        <View key={id} style={{ flex: 1, minWidth: 0 }}>
                          <SampleCard sampleId={id} />
                        </View>
                      ))}
                    </View>
                  </Stack>
                )}
              </Card>

              <Card level={2} title={t('answerPrompt.range.title')}>
                <Reading read={share}>
                  {(sData) => {
                    const item = sData.items[0];
                    const ratio =
                      item === undefined
                        ? null
                        : item.value !== null
                          ? item.value
                          : item.base > 0
                            ? item.count / item.base
                            : null;
                    return (
                      <Stack gap={12}>
                        {item !== undefined && item.value !== null ? (
                          <Sounding
                            value={item.value}
                            low={item.low ?? undefined}
                            high={item.high ?? undefined}
                            says={format.percent(item.value)}
                            range={
                              item.low !== null && item.high !== null
                                ? `${format.percent(item.low)}–${format.percent(item.high)}`
                                : undefined
                            }
                            label={t('answerPrompt.range.counts', {
                              count: item.count,
                              base: format.number(item.base),
                              needs: format.number(item.needs),
                              prompts: format.number(item.prompts),
                            })}
                          />
                        ) : item !== undefined && ratio !== null ? (
                          <Progress
                            label={t('answerPrompt.range.title')}
                            share={Math.max(0, Math.min(1, ratio))}
                            value={`${format.number(item.count)}/${format.number(item.base)}`}
                            state="plain"
                          />
                        ) : null}
                        {item !== undefined ? (
                          <Text>
                            {t('answerPrompt.range.counts', {
                              count: item.count,
                              base: format.number(item.base),
                              needs: format.number(item.needs),
                              prompts: format.number(item.prompts),
                            })}
                          </Text>
                        ) : null}
                        <Text size="small" tone="dim">
                          {t('answerPrompt.range.from_memory', {
                            count: data.from_memory,
                          })}
                        </Text>
                        <Text size="small" tone="dim">
                          {t('answerPrompt.range.no_product', {
                            count: data.no_product,
                          })}
                        </Text>
                      </Stack>
                    );
                  }}
                </Reading>
              </Card>
            </Stack>
          );
        }}
      </Reading>

      <Card
        level={2}
        title={t('answerPrompt.cited.title')}
        actions={
          <Button
            label={t('answerPrompt.open_sources')}
            size="small"
            kind="ghost"
            href={go.to('AnswerSources', { product: productKey })}
          />
        }
      >
        <ListReading read={sources} empty={<Empty icon="link">{t('answerPrompt.cited.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('answerPrompt.cited.title')}
                rows={items}
                keyOf={(row) => row.id}
                columns={[
                  { key: 'host', head: t('answerPrompt.cited.url'), cell: (row) => row.host },
                  {
                    key: 'kind',
                    head: t('answerPrompt.cited.kind'),
                    cell: (row) => t(sourceKindWords[row.kind]),
                  },
                  {
                    key: 'us',
                    head: t('answerPrompt.cited.us'),
                    cell: (row) => (
                      <Chip
                        state={row.names_us === 'yes' ? 'fair' : row.names_us === 'no' ? 'foul' : 'plain'}
                      >
                        {row.names_us === 'yes'
                          ? t('answerPrompt.cited.yes')
                          : row.names_us === 'no'
                            ? t('answerPrompt.cited.no')
                            : t('answerPrompt.cited.unknown')}
                      </Chip>
                    ),
                  },
                ]}
              />
              {sources.hasMore ? (
                <Button label={t('answerPrompt.show_more')} onPress={sources.more} anchor="cited-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {showAll ? <AllAnswersDrawer promptId={promptId} onClose={() => setShowAll(false)} /> : null}
    </Stack>
  );
}
