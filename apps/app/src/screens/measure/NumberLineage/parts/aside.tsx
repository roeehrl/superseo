/** Aside cards for NumberLineage: freshness, corrections, meaning (read-only platform definition), and insights. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Facts, Link, Note, Row, Stack, Tag, Text, Timeline } from '@superseo/ui';
import type { LineageData, LineageWindow } from './lineage.ts';

const { useGo } = screenHooks('NumberLineage');

export function FreshnessCard({ lineage }: { lineage: LineageData }) {
  const { t, format } = useWords();
  const { freshness } = lineage;
  return (
    <Card title={t('numberLineage.fresh.title')} level={2} anchor="freshness">
      <Facts
        termWidth={120}
        items={[
          {
            key: 'last',
            term: t('numberLineage.fresh.last_day'),
            value: freshness.last_day ? format.day(freshness.last_day) : t('numberLineage.fresh.none'),
          },
          {
            key: 'final',
            term: t('numberLineage.fresh.final_to'),
            value: freshness.final_to ? format.day(freshness.final_to) : t('numberLineage.fresh.none'),
          },
          {
            key: 'fetched',
            term: t('numberLineage.fresh.fetched_at'),
            value: freshness.fetched_at
              ? format.dateTime(freshness.fetched_at)
              : t('numberLineage.fresh.none'),
          },
          {
            key: 'next',
            term: t('numberLineage.fresh.next_run_at'),
            value: freshness.next_run_at
              ? format.dateTime(freshness.next_run_at)
              : t('numberLineage.fresh.none'),
          },
        ]}
      />
    </Card>
  );
}

export function CorrectionsCard({ lineage }: { lineage: LineageData }) {
  const { t, format } = useWords();
  return (
    <Card
      title={t('numberLineage.corrections.title')}
      level={2}
      note={t('numberLineage.corrections.count', { count: lineage.corrections.length })}
      anchor="corrections"
      footer={
        <Text size="small" tone="dim">
          {t('numberLineage.corrections.platform_note')}
        </Text>
      }
    >
      {lineage.corrections.length === 0 ? (
        <Text size="small" tone="dim">
          {t('numberLineage.corrections.empty')}
        </Text>
      ) : (
        <Timeline
          label={t('numberLineage.corrections.title')}
          items={lineage.corrections.map((item, index) => ({
            key: `${item.day}-${item.at}-${index}`,
            when: format.dateTime(item.at),
            title: `${item.source} · ${format.day(item.day)}`,
            state: 'watch',
            stateLabel: t('numberLineage.corrections.replaced'),
            detail: (
              <Stack gap={2}>
                <Text size="small" tone="dim">
                  {item.why}
                </Text>
                <Text size="small" face="mono">
                  {t('numberLineage.corrections.change', {
                    old: item.old === null ? '–' : format.number(item.old),
                    new: item.new === null ? '–' : format.number(item.new),
                  })}
                </Text>
              </Stack>
            ),
          }))}
        />
      )}
    </Card>
  );
}

export function MeaningCard({
  lineage,
  productKey,
  window,
}: {
  lineage: LineageData;
  productKey: string | undefined;
  window: LineageWindow;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const def = lineage.definition;
  return (
    <Card title={t('numberLineage.meaning.title')} level={2} anchor="meaning" actions={<Tag>{def.key}</Tag>}>
      <Stack gap={12}>
        {/* Settled change 18a §14 row 13: definitions belong to the platform and cannot be edited. */}
        <Note state="plain" icon="lock" title={t('numberLineage.meaning.platform_owned')} />
        <Facts
          termWidth={116}
          items={[
            { key: 'key', term: t('numberLineage.meaning.key'), value: def.key },
            { key: 'unit', term: t('numberLineage.meaning.unit'), value: def.unit },
            { key: 'agg', term: t('numberLineage.meaning.aggregation'), value: def.aggregation },
            { key: 'def', term: t('numberLineage.meaning.definition'), value: def.definition },
            { key: 'read', term: t('numberLineage.meaning.how_to_read'), value: def.how_to_read },
            ...(def.never_conclude
              ? [
                  {
                    key: 'never',
                    term: t('numberLineage.meaning.never_conclude'),
                    value: def.never_conclude,
                  },
                ]
              : []),
            ...(def.floor === null
              ? []
              : [
                  {
                    key: 'floor',
                    term: t('numberLineage.meaning.floor'),
                    value: t('numberLineage.meaning.floor_value', { floor: format.number(def.floor) }),
                  },
                ]),
            ...(def.fresh === null
              ? []
              : [{ key: 'fresh', term: t('numberLineage.meaning.freshness'), value: def.fresh }]),
            ...(def.rules.length === 0
              ? []
              : [
                  {
                    key: 'rules',
                    term: t('numberLineage.meaning.rules'),
                    value: format.list(def.rules),
                  },
                ]),
          ]}
        />
        <Link href={go.to('Data', {})} size="small" anchor="shorten-data">
          {t('numberLineage.shorten_data')}
        </Link>
        <Stack gap={4}>
          <Text size="tiny" tone="faint">
            {t('numberLineage.meaning.shown_on')}
          </Text>
          <Row wrap gap={8}>
            <Link href={go.to('Main', {})} size="small">
              {t('numberLineage.open_main')}
            </Link>
            <Link href={go.to('Numbers', { window })} size="small">
              {t('numberLineage.all_numbers')}
            </Link>
            {productKey === undefined ? null : (
              <>
                <Link href={go.to('ProductNumbers', { product: productKey, window })} size="small">
                  {t('numberLineage.open_product_numbers')}
                </Link>
                <Link href={go.to('ProductStores', { product: productKey, window })} size="small">
                  {t('numberLineage.open_stores')}
                </Link>
              </>
            )}
          </Row>
        </Stack>
        <Text size="tiny" face="mono" tone="faint">
          {t('numberLineage.meaning.call_label')}
        </Text>
      </Stack>
    </Card>
  );
}

export function DerivedInsightsCard({
  insightsRead,
}: {
  insightsRead: Read<DataOf<'main', 'insight.list'>>;
}) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Card title={t('numberLineage.insights.title')} level={2} anchor="derived-insights">
      <Reading read={insightsRead}>
        {({ items }) =>
          items.length === 0 ? (
            <Text size="small" tone="dim">
              {t('numberLineage.insights.empty')}
            </Text>
          ) : (
            <Stack gap={12}>
              {items.map((insight) => (
                <Row key={insight.id} wrap gap={8}>
                  <Stack gap={2}>
                    <Text size="small" weight={600}>
                      {insight.sentence}
                    </Text>
                    {insight.rung === null ? null : (
                      <Chip state="plain">{t('numberLineage.insights.rung', { rung: insight.rung })}</Chip>
                    )}
                  </Stack>
                  <Button
                    label={t('numberLineage.open_insight')}
                    size="small"
                    href={go.to('Insights', { insight: insight.id })}
                  />
                </Row>
              ))}
            </Stack>
          )
        }
      </Reading>
    </Card>
  );
}
