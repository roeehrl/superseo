/** Cited sources for AI answers: `/p/:product/answers/sources`. Chapter 18a section 10.4. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Display,
  Drawer,
  Empty,
  Facts,
  Grow,
  Note,
  PageHead,
  Progress,
  Row,
  Segments,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import { View } from 'react-native';
import { SourcesExtras } from './parts/extras.tsx';
import {
  type ListingState,
  listingStateWords,
  OfProduct,
  sourceKindWords,
  useTold,
  wayInWords,
} from './parts/shared.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('AnswerSources');

const windowOptions = ['28d', 'prev', '6w'] as const;
const windowWords = {
  '28d': 'answerSources.window.28d',
  prev: 'answerSources.window.prev',
  '6w': 'answerSources.window.6w',
} as const;

function SourceDrawer({
  sourceId,
  window,
  onClose,
}: {
  sourceId: string;
  window: string;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const detail = useRead(
    'sample.source_get',
    { source_id: sourceId, window: window as '28d' },
    { events: ['round.*'] },
  );
  return (
    <Drawer
      open
      title={t('answerSources.sources.drawer_title')}
      closeLabel={t('answerSources.close')}
      onClose={onClose}
      anchor="source-drawer"
    >
      <Reading read={detail}>
        {(data) => (
          <Stack gap={16}>
            <Text size="small" face="mono">
              {data.source.url}
            </Text>
            <Stack gap={4}>
              <Text weight={600}>{t('answerSources.sources.way_in_says')}</Text>
              <Text size="small">{data.way_in.says}</Text>
            </Stack>
            <Facts
              items={[
                {
                  key: 'way',
                  term: t('answerSources.sources.way_in'),
                  value: t(wayInWords[data.way_in.way]),
                },
                ...(data.way_in.routes.length > 0
                  ? [
                      {
                        key: 'routes',
                        term: t('answerSources.sources.routes'),
                        value: format.list(data.way_in.routes),
                      },
                    ]
                  : []),
                ...(data.way_in.text_tiers.length > 0
                  ? [
                      {
                        key: 'tiers',
                        term: t('answerSources.sources.text_tiers'),
                        value: format.list(data.way_in.text_tiers),
                      },
                    ]
                  : []),
                ...(data.way_in.effort !== null
                  ? [
                      {
                        key: 'effort',
                        term: t('answerSources.sources.effort'),
                        value: data.way_in.effort,
                      },
                    ]
                  : []),
                ...(data.way_in.venue !== null
                  ? [
                      {
                        key: 'venue',
                        term: t('answerSources.sources.venue'),
                        value: data.way_in.venue.name,
                      },
                    ]
                  : []),
                ...(data.way_in.listing !== null
                  ? [
                      {
                        key: 'listing',
                        term: t('answerSources.sources.listing'),
                        value:
                          data.way_in.listing.url ??
                          (data.way_in.listing.state in listingStateWords
                            ? t(listingStateWords[data.way_in.listing.state as ListingState])
                            : data.way_in.listing.state),
                      },
                    ]
                  : []),
              ]}
            />
            {data.prompts.length > 0 ? (
              <Stack gap={6}>
                <Text weight={600}>{t('answerSources.sources.prompts_title')}</Text>
                {data.prompts.map((p) => (
                  <Row key={p.prompt_id} justify="spread" gap={8}>
                    <Text size="small">{p.text}</Text>
                    <Text size="small" face="mono">
                      {`${format.number(p.count)} / ${format.number(p.base)}`}
                    </Text>
                  </Row>
                ))}
              </Stack>
            ) : null}
            {data.answers.length > 0 ? (
              <Stack gap={6}>
                <Text weight={600}>{t('answerSources.sources.answers_title')}</Text>
                {data.answers.map((ans) => (
                  <Row key={ans.sample_id} justify="spread" wrap gap={8}>
                    <Row wrap gap={6}>
                      <Chip state="plain">{ans.engine_name}</Chip>
                      <Text size="small" tone="dim">
                        {t('answerSources.sources.answer_position', { pos: ans.position })}
                      </Text>
                      {ans.asked_at !== null ? (
                        <Text size="small" tone="dim">
                          {format.dateTime(ans.asked_at)}
                        </Text>
                      ) : null}
                    </Row>
                    <Chip state={ans.named === true ? 'fair' : ans.named === false ? 'foul' : 'plain'}>
                      {ans.named === true
                        ? t('answerSources.sources.answer_named')
                        : ans.named === false
                          ? t('answerSources.sources.answer_absent')
                          : t('answerSources.sources.unknown')}
                    </Chip>
                  </Row>
                ))}
              </Stack>
            ) : null}
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

function SourcesView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const { width, colors } = useTheme();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();
  const [openSourceId, setOpenSourceId] = useState<string | null>(null);

  const window = params.window;
  const engine = params.engine;

  const allShares = useRead(
    'sample.share',
    { product_id: product.id, window: window as '28d', by: 'engine' },
    { events: ['round.*'] },
  );
  const sources = useReadPages(
    'sample.source_list',
    {
      product_id: product.id,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      limit: 50,
    },
    { events: ['round.*'] },
  );
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('answerSources.archived.about') : undefined;
  const checkSource = useAct('sample.source_check', {
    refresh: ['sample.source_list'],
    onDone: () => tell(t('answerSources.sources.checked')),
  });
  const exporter = useAct('sample.source_export', {
    onDone: (file) => {
      void platform.files.save({
        name: file.name,
        contentType: file.content_type,
        link: file.link,
      });
      tell(t('answerSources.exported'));
    },
  });

  const exportInput = {
    product_id: product.id,
    window: window as '28d',
    ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
    format: 'csv' as const,
  };

  const engineOptions =
    allShares.state === 'ready'
      ? allShares.data.items
          .filter((item) => item.engine !== null)
          .map((item) => ({ value: item.engine ?? '', label: item.engine_name ?? item.engine ?? '' }))
      : [];

  const summary = sources.beside?.summary;
  const title =
    summary !== undefined
      ? t('answerSources.title.counts', {
          sources: format.number(summary.sources),
          namingUs: format.number(summary.naming_us),
          product: product.name,
        })
      : t('answerSources.title.default', { product: product.name });

  const engineBreakdown = (() => {
    const counts = new Map<
      string,
      { engine: string; name: string; named: number; gap: number; unknown: number }
    >();
    for (const row of sources.items) {
      for (const eng of row.engines) {
        if (eng.count <= 0) continue;
        const current = counts.get(eng.engine) ?? {
          engine: eng.engine,
          name: eng.name,
          named: 0,
          gap: 0,
          unknown: 0,
        };
        if (row.names_us === 'yes') current.named += eng.count;
        else if (row.names_us === 'no') current.gap += eng.count;
        else current.unknown += eng.count;
        counts.set(eng.engine, current);
      }
    }
    return [...counts.values()];
  })();
  const maxEngineTotal = Math.max(
    1,
    ...engineBreakdown.map((entry) => entry.named + entry.gap + entry.unknown),
  );

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('answerSources.eyebrow', { product: product.name })}
        title={title}
        sub={t('answerSources.sub')}
        actions={
          <>
            <Button
              label={t('answerSources.export_csv')}
              icon="download"
              busy={exporter.isBusy}
              disabled={exporter.whyNot !== null}
              reason={exporter.whyNot ?? undefined}
              call={{
                operation: 'sample.source_export',
                input: exportInput,
              }}
              onPress={() => void exporter.act(exportInput)}
              anchor="export-sources"
            />
            <Button
              label={t('answerSources.open_answers')}
              kind="ghost"
              href={go.to('ProductAIAnswers', { product: product.key })}
            />
          </>
        }
      />
      <ActAnswer act={exporter} label={t('answerSources.export_csv')} />
      {told}
      {isArchived ? (
        <Note state="watch" title={t('answerSources.archived.title')} anchor="archived-readonly">
          {t('answerSources.archived.about')}
        </Note>
      ) : null}

      <Row wrap gap={8} anchor="answers-subtabs">
        <Button
          label={t('answerSources.tabs.visibility')}
          size="small"
          kind="ghost"
          href={go.to('ProductAIAnswers', { product: product.key })}
        />
        <Button
          label={t('answerSources.tabs.prompts')}
          size="small"
          kind="ghost"
          href={go.to('AnswerPrompt', { product: product.key })}
        />
        <Button
          label={t('answerSources.tabs.sources')}
          size="small"
          kind="ink"
          href={go.to('AnswerSources', { product: product.key })}
        />
        <Button
          label={t('answerSources.tabs.readiness')}
          size="small"
          kind="ghost"
          href={go.to('AgentReadiness', { product: product.key })}
        />
      </Row>

      <Row wrap gap={12}>
        <Segments
          label={t('answerSources.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={windowOptions.map((value) => ({ value, label: t(windowWords[value]) }))}
          anchor="window"
        />
        {engineOptions.length > 0 ? (
          <Segments
            label={t('answerSources.engine')}
            value={engine ?? 'all'}
            onChange={(next) => setParams({ engine: next === 'all' ? null : next })}
            options={[{ value: 'all', label: t('answerSources.all_engines') }, ...engineOptions]}
            anchor="engine"
          />
        ) : null}
        <Grow />
        <Button
          label={t('answerSources.open_prompts')}
          size="small"
          kind="ghost"
          href={go.to('AnswerPrompt', { product: product.key })}
        />
        <Button label={t('answerSources.open_chats')} size="small" kind="ghost" href={go.to('Chats', {})} />
      </Row>

      {summary === undefined && engineBreakdown.length === 0 ? null : (
        <Card level={2} anchor="sources-hero" label={t('answerSources.hero.engines_title')}>
          <View
            style={{
              flexDirection: width === 'phone' ? 'column' : 'row',
              gap: 24,
              alignItems: width === 'phone' ? 'stretch' : 'center',
            }}
          >
            {summary === undefined ? null : (
              <View style={{ minWidth: 200 }}>
                <Stack gap={4}>
                  <Display>
                    {t('answerSources.hero.ratio', {
                      namingUs: format.number(summary.naming_us),
                      sources: format.number(summary.sources),
                    })}
                  </Display>
                  <Text size="small" tone="dim">
                    {t('answerSources.hero.ratio_note', { product: product.name })}
                  </Text>
                </Stack>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('answerSources.hero.engines_title')}
                </Text>
                {engineBreakdown.length === 0 ? (
                  <Text size="small" tone="faint">
                    {t('answerSources.hero.engines_empty')}
                  </Text>
                ) : (
                  <Stack gap={8}>
                    {engineBreakdown.map((entry) => {
                      const total = entry.named + entry.gap + entry.unknown;
                      return (
                        <Row key={entry.engine} gap={12} align="center">
                          <View style={{ width: 96, flexShrink: 0 }}>
                            <Text size="small">{entry.name}</Text>
                          </View>
                          <View
                            style={{
                              flex: 1,
                              height: 12,
                              borderRadius: 4,
                              backgroundColor: colors.chart,
                              flexDirection: 'row',
                              overflow: 'hidden',
                            }}
                          >
                            {entry.named > 0 ? (
                              <View
                                style={{
                                  flex: entry.named,
                                  backgroundColor: colors.sea,
                                }}
                              />
                            ) : null}
                            {entry.gap > 0 ? (
                              <View
                                style={{
                                  flex: entry.gap,
                                  backgroundColor: colors.magenta,
                                }}
                              />
                            ) : null}
                            {entry.unknown > 0 ? (
                              <View
                                style={{
                                  flex: entry.unknown,
                                  backgroundColor: colors.line2,
                                }}
                              />
                            ) : null}
                            {maxEngineTotal > total ? (
                              <View style={{ flex: maxEngineTotal - total }} />
                            ) : null}
                          </View>
                          <View style={{ width: 40, alignItems: 'flex-end', flexShrink: 0 }}>
                            <Text size="tiny" face="mono" tone="dim">
                              {format.number(total)}
                            </Text>
                          </View>
                        </Row>
                      );
                    })}
                  </Stack>
                )}
              </Stack>
            </View>
          </View>
        </Card>
      )}

      <Card level={2} title={t('answerSources.sources.title')}>
        <ActAnswer act={checkSource} label={t('answerSources.sources.check')} />
        {summary !== undefined && summary.answers > 0 && summary.searched === 0 ? (
          <Note state="plain" title={t('answerSources.sources.from_memory_note')} />
        ) : null}
        <ListReading read={sources} empty={<Empty icon="link">{t('answerSources.sources.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('answerSources.sources.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `source-${row.id}`}
                minWidth={940}
                columns={[
                  {
                    key: 'url',
                    head: t('answerSources.sources.url'),
                    share: 2.2,
                    cell: (row) => {
                      const titleOut = sources.outside.find((o) => o.source === `cited_source:${row.id}`);
                      return (
                        <Stack gap={2}>
                          <Text size="small" face="mono">
                            {row.host}
                          </Text>
                          {titleOut !== undefined ? <Outside text={titleOut} short /> : null}
                        </Stack>
                      );
                    },
                  },
                  {
                    key: 'kind',
                    head: t('answerSources.sources.kind'),
                    share: 1.0,
                    cell: (row) => t(sourceKindWords[row.kind]),
                  },
                  {
                    key: 'engines',
                    head: t('answerSources.sources.engines'),
                    share: 1.4,
                    cell: (row) =>
                      row.engines.filter((e) => e.count > 0).length === 0 ? (
                        <Text size="small" tone="faint">
                          {t('answerSources.sources.no_engines')}
                        </Text>
                      ) : (
                        <Row wrap gap={4}>
                          {row.engines
                            .filter((e) => e.count > 0)
                            .map((eng) => (
                              <Chip key={eng.engine} state="plain">
                                {`${eng.name} (${format.number(eng.count)})`}
                              </Chip>
                            ))}
                        </Row>
                      ),
                  },
                  {
                    key: 'us',
                    head: t('answerSources.sources.us'),
                    share: 0.9,
                    cell: (row) => (
                      <Row wrap gap={4}>
                        <Chip
                          state={row.names_us === 'yes' ? 'fair' : row.names_us === 'no' ? 'foul' : 'plain'}
                        >
                          {row.names_us === 'yes'
                            ? t('answerSources.sources.yes')
                            : row.names_us === 'no'
                              ? t('answerSources.sources.no')
                              : t('answerSources.sources.unknown')}
                        </Chip>
                        {row.is_gap ? <Chip state="watch">{t('answerSources.sources.gap')}</Chip> : null}
                      </Row>
                    ),
                  },
                  {
                    key: 'share',
                    head: t('answerSources.sources.share'),
                    share: 1.3,
                    cell: (row) => {
                      const ratio = row.value !== null ? row.value : row.base > 0 ? row.count / row.base : 0;
                      const label =
                        row.value !== null
                          ? format.percent(row.value)
                          : `${format.number(row.count)} / ${format.number(row.base)}`;
                      return row.value !== null && row.low !== null && row.high !== null ? (
                        <Sounding
                          value={row.value}
                          low={row.low}
                          high={row.high}
                          says={label}
                          label={`${row.host}: ${label}`}
                        />
                      ) : (
                        <Stack gap={4}>
                          <Text size="small" face="mono">
                            {label}
                          </Text>
                          <Progress
                            label={row.host}
                            share={Math.max(0, Math.min(1, ratio))}
                            value={label}
                            state={row.is_gap ? 'watch' : 'plain'}
                          />
                        </Stack>
                      );
                    },
                  },
                  {
                    key: 'what_puts',
                    head: t('answerSources.sources.what_puts'),
                    share: 1.7,
                    cell: (row) => (
                      <Text size="small" tone="dim">
                        {t(wayInWords[row.way_in])}
                      </Text>
                    ),
                  },
                  {
                    key: 'actions',
                    head: t('answerSources.actions'),
                    share: 1.2,
                    quiet: true,
                    cell: (row) => (
                      <Row wrap gap={6}>
                        <Button
                          label={t('answerSources.sources.details')}
                          name={t('answerSources.sources.details_one', { host: row.host })}
                          size="small"
                          onPress={() => setOpenSourceId(row.id)}
                          anchor={`source-details-${row.id}`}
                        />
                        <ActButton
                          act={checkSource}
                          input={{ source_id: row.id }}
                          label={t('answerSources.sources.check')}
                          name={t('answerSources.sources.check_one', { host: row.host })}
                          size="small"
                          disabled={isArchived}
                          reason={archivedReason}
                          elsewhere
                          anchor={`source-check-${row.id}`}
                        />
                      </Row>
                    ),
                  },
                ]}
              />
              {sources.hasMore ? (
                <Button label={t('answerSources.show_more')} onPress={sources.more} anchor="sources-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <SourcesExtras
        productId={product.id}
        productKey={product.key}
        window={window}
        engine={engine}
        isArchived={isArchived}
        onDone={tell}
      />

      {openSourceId === null ? null : (
        <SourceDrawer sourceId={openSourceId} window={window} onClose={() => setOpenSourceId(null)} />
      )}
    </Stack>
  );
}

function AnswerSources() {
  const { t } = useWords();
  const [{ product }] = useParams();
  const go = useGo();
  return (
    <OfProduct
      address={product}
      title={t('screen.AnswerSources')}
      gone={{
        says: t('answerSources.gone', { product }),
        action: t('answerSources.all_products'),
        href: go.to('Products', {}),
      }}
    >
      {(one) => <SourcesView key={one.id} product={one} />}
    </OfProduct>
  );
}

export default defineScreen('AnswerSources', {
  Component: AnswerSources,
  title: (t) => t('screen.AnswerSources'),
});
