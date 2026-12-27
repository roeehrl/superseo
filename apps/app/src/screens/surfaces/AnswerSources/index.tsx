/** Cited sources for AI answers: `/p/:product/answers/sources`. Chapter 18a section 10.4. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Drawer,
  Empty,
  Grow,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { SourcesExtras } from './parts/extras.tsx';
import { OfProduct, useTold } from './parts/shared.tsx';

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
          </Stack>
        )}
      </Reading>
    </Drawer>
  );
}

function SourcesView({ product }: { product: Product }) {
  const { t, format } = useWords();
  const { platform, cache } = useEngine();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, tell] = useTold();
  const [openSourceId, setOpenSourceId] = useState<string | null>(null);
  const exportWhyNot = useWhyNot('sample.source_export');

  const window = params.window;
  const engine = params.engine;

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
  const checkSource = useAct('sample.source_check', {
    refresh: ['sample.source_list'],
    onDone: () => tell(t('answerSources.sources.checked')),
  });

  const handleExport = async () => {
    const input = {
      product_id: product.id,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      format: 'csv' as const,
    };
    const key = cache.keyOf('sample.source_export', input);
    const reading = await cache.read(key, 'sample.source_export', input, {
      signal: new AbortController().signal,
      keep: false,
    });
    if (reading.answer.status === 'ok') {
      const data = reading.answer.data as { name: string; content_type: string; text?: string };
      if (data.text !== undefined) {
        await platform.files.save({
          name: data.name,
          contentType: data.content_type,
          text: data.text,
        });
        tell(t('answerSources.exported'));
      }
    }
  };

  const summary = sources.beside?.summary;
  const title =
    summary !== undefined
      ? t('answerSources.title.counts', {
          sources: format.number(summary.sources),
          namingUs: format.number(summary.naming_us),
          product: product.name,
        })
      : t('answerSources.title.default', { product: product.name });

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
              disabled={exportWhyNot !== null}
              reason={exportWhyNot ?? undefined}
              call={{
                operation: 'sample.source_export',
                input: {
                  product_id: product.id,
                  window: window as '28d',
                  ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
                  format: 'csv',
                },
              }}
              onPress={() => void handleExport()}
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
      {told}

      <Row wrap gap={12}>
        <Segments
          label={t('answerSources.window')}
          value={window}
          onChange={(next) => setParams({ window: next })}
          options={windowOptions.map((value) => ({ value, label: t(windowWords[value]) }))}
          anchor="window"
        />
        <Grow />
        <Button
          label={t('answerSources.open_prompts')}
          size="small"
          kind="ghost"
          href={go.to('AnswerPrompt', { product: product.key })}
        />
        <Button label={t('answerSources.open_chats')} size="small" kind="ghost" href={go.to('Chats', {})} />
      </Row>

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
                columns={[
                  {
                    key: 'url',
                    head: t('answerSources.sources.url'),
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
                  { key: 'kind', head: t('answerSources.sources.kind'), cell: (row) => row.kind },
                  {
                    key: 'us',
                    head: t('answerSources.sources.us'),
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
                    numeric: true,
                    cell: (row) =>
                      row.value !== null
                        ? format.percent(row.value)
                        : `${format.number(row.count)} / ${format.number(row.base)}`,
                  },
                  {
                    key: 'actions',
                    head: t('answerSources.actions'),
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
