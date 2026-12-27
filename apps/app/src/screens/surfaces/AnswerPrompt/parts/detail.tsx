/** Single prompt view: run grid, two answers side by side, cited sources, range counts, all answers drawer. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Card, Chip, Drawer, Empty, Row, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useReadPages, useAct, useGo } = screenHooks('AnswerPrompt');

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
                  cell: (row) => <Chip state="plain">{row.state}</Chip>,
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
              </Row>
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
          const sampleIds = data.engines
            .flatMap((engine) => engine.runs)
            .filter((run) => run.state === 'ok')
            .slice(0, 2)
            .map((run) => run.sample_id);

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
                                <Chip key={run.sample_id} state={state} anchor={`run-${run.sample_id}`}>
                                  {label}
                                </Chip>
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
                    {sampleIds.map((id) => (
                      <SampleCard key={id} sampleId={id} />
                    ))}
                  </Stack>
                )}
              </Card>

              <Card level={2} title={t('answerPrompt.range.title')}>
                <Reading read={share}>
                  {(sData) => {
                    const item = sData.items[0];
                    return (
                      <Stack gap={6}>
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
            <Table
              label={t('answerPrompt.cited.title')}
              rows={items}
              keyOf={(row) => row.id}
              columns={[
                { key: 'host', head: t('answerPrompt.cited.url'), cell: (row) => row.host },
                { key: 'kind', head: t('answerPrompt.cited.kind'), cell: (row) => row.kind },
                {
                  key: 'us',
                  head: t('answerPrompt.cited.us'),
                  cell: (row) => (
                    <Chip state={row.names_us === 'yes' ? 'fair' : row.names_us === 'no' ? 'foul' : 'plain'}>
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
          )}
        </ListReading>
      </Card>

      {showAll ? <AllAnswersDrawer promptId={promptId} onClose={() => setShowAll(false)} /> : null}
    </Stack>
  );
}
