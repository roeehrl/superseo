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
type Mention = DataOf<'main', 'sample.get'>['mentions'][number];
type MentionStance = Mention['stance'];
type MentionDescribed = NonNullable<Mention['described']>;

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

const describedWords = {
  accurate: 'answerPrompt.answers.described_accurate',
  incomplete: 'answerPrompt.answers.described_incomplete',
  outdated: 'answerPrompt.answers.described_outdated',
  wrong: 'answerPrompt.answers.described_wrong',
  mixed_up: 'answerPrompt.answers.described_mixed_up',
} as const satisfies Record<MentionDescribed, string>;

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

function SampleCard({
  sampleId,
  isArchived,
  archivedReason,
  onDone,
}: {
  sampleId: string;
  isArchived: boolean;
  archivedReason: string | undefined;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const sample = useRead('sample.get', { sample_id: sampleId }, { events: ['round.*'] });
  const setVerdict = useAct('sample.verdict_set', {
    refresh: ['sample.get', 'sample.prompt_get', 'sample.list', 'sample.share'],
    onDone: () => onDone(t('answerPrompt.answers.verdict_saved')),
  });
  return (
    <Card level={3} anchor={`answer-${sampleId}`} label={t('answerPrompt.answers.title')}>
      <Reading read={sample}>
        {(data) => {
          const text = sample.outside.find((o) => o.source === `sample:${data.sample.id}`);
          const answer = data.sample.answer;
          return (
            <Stack gap={8}>
              <Row wrap gap={8}>
                <Chip state="plain">{data.sample.engine_name}</Chip>
                {data.sample.asked_at !== null ? (
                  <Text size="small" tone="dim">
                    {format.dateTime(data.sample.asked_at)}
                  </Text>
                ) : null}
                {answer?.is_extra ? <Chip state="watch">{t('answerPrompt.grid.extra')}</Chip> : null}
                {answer?.named_by === 'person' ? (
                  <Chip state="sea">{t('answerPrompt.answers.verdict_by_person')}</Chip>
                ) : null}
                <Text size="small" tone="dim">
                  {t('answerPrompt.answers.sources_count', { count: data.sources.length })}
                </Text>
              </Row>
              {answer !== null ? (
                <Row wrap gap={6} align="center">
                  <Text size="small" tone="dim">
                    {t('answerPrompt.answers.verdict_label')}
                  </Text>
                  <ActButton
                    act={setVerdict}
                    input={{ sample_id: data.sample.id, named: true, named_first: true }}
                    label={t('answerPrompt.grid.cell_named_first')}
                    size="small"
                    kind={answer.named_first === true ? 'ink' : 'ghost'}
                    disabled={isArchived}
                    reason={archivedReason}
                    elsewhere
                    anchor={`verdict-first-${data.sample.id}`}
                  />
                  <ActButton
                    act={setVerdict}
                    input={{ sample_id: data.sample.id, named: true, named_first: false }}
                    label={t('answerPrompt.grid.cell_named')}
                    size="small"
                    kind={answer.named === true && answer.named_first !== true ? 'ink' : 'ghost'}
                    disabled={isArchived}
                    reason={archivedReason}
                    elsewhere
                    anchor={`verdict-named-${data.sample.id}`}
                  />
                  <ActButton
                    act={setVerdict}
                    input={{ sample_id: data.sample.id, named: false, named_first: false }}
                    label={t('answerPrompt.grid.cell_absent')}
                    size="small"
                    kind={answer.named === false ? 'ink' : 'ghost'}
                    disabled={isArchived}
                    reason={archivedReason}
                    elsewhere
                    anchor={`verdict-absent-${data.sample.id}`}
                  />
                </Row>
              ) : null}
              <ActAnswer act={setVerdict} label={t('answerPrompt.answers.verdict_label')} />
              {data.mentions.length > 0 ? (
                <Stack gap={4}>
                  <Text size="small" weight={600}>
                    {t('answerPrompt.answers.mentions', { count: data.mentions.length })}
                  </Text>
                  <Row wrap gap={6}>
                    {data.mentions.map((mention) => {
                      const quote =
                        'quote' in mention && typeof mention.quote === 'string' && mention.quote.trim() !== ''
                          ? mention.quote.trim()
                          : null;
                      const parts = [
                        `${mention.order}. ${mention.name}`,
                        t(stanceWords[mention.stance]),
                        ...(mention.described !== null ? [t(describedWords[mention.described])] : []),
                      ];
                      return (
                        <Stack key={mention.id} gap={2}>
                          <Chip state={mention.is_ours ? 'fair' : mention.is_competitor ? 'watch' : 'plain'}>
                            {parts.join(' · ')}
                          </Chip>
                          {quote !== null ? (
                            <Outside
                              text={{
                                from: text?.from ?? data.sample.engine_name,
                                source: text?.source ?? `sample:${data.sample.id}`,
                                read_at: text?.read_at ?? data.sample.asked_at ?? '',
                                text: quote,
                              }}
                              short
                            />
                          ) : null}
                        </Stack>
                      );
                    })}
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
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  promptId: string;
  window: string;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('answerPrompt.archived.about') : undefined;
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
                      disabled={isArchived}
                      reason={archivedReason}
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
                          <SampleCard
                            sampleId={id}
                            isArchived={isArchived}
                            archivedReason={archivedReason}
                            onDone={onDone}
                          />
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
