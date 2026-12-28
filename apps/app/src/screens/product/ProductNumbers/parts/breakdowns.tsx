/** Breakdowns for ProductNumbers: by-store comparison, tracked store keywords, and tagged campaign links. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Delta, Empty, Stack, Table, Text } from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { keywordChangeKeys, type MetricQueried, stepLabelKeys, storeComparisonRows } from './helpers.ts';

const { useGo } = screenHooks('ProductNumbers');

export function StoresCard({ items }: { items: readonly MetricQueried[] }) {
  const { t, format } = useWords();
  const findVal = (metric: string | null) => {
    if (metric === null) return null;
    const row = items.find((one) => one.metric === metric && Object.keys(one.dimensions).length === 0);
    return row?.value ?? null;
  };
  return (
    <Card
      title={t('productNumbers.stores.title')}
      level={2}
      note={t('productNumbers.stores.note')}
      body="flush"
      anchor="by-store"
    >
      <Table
        label={t('productNumbers.stores.title')}
        rows={storeComparisonRows.map((row) => ({ ...row, id: row.key }))}
        keyOf={({ id }) => id}
        columns={[
          {
            key: 'metric',
            head: t('productNumbers.stores.col_metric'),
            share: 1.4,
            cell: (row) => <Text size="small">{t(stepLabelKeys[row.key])}</Text>,
          },
          {
            key: 'apple',
            head: t('productNumbers.stores.col_apple'),
            numeric: true,
            cell: (row) => {
              const val = findVal(row.apple);
              return (
                <Text
                  size="small"
                  face={val === null ? undefined : 'mono'}
                  tone={val === null ? 'faint' : 'ink'}
                >
                  {val === null ? t('productNumbers.stores.not_reported') : format.number(val)}
                </Text>
              );
            },
          },
          {
            key: 'play',
            head: t('productNumbers.stores.col_play'),
            numeric: true,
            cell: (row) => {
              const val = findVal(row.play);
              return (
                <Text
                  size="small"
                  face={val === null ? undefined : 'mono'}
                  tone={val === null ? 'faint' : 'ink'}
                >
                  {val === null ? t('productNumbers.stores.not_reported') : format.number(val)}
                </Text>
              );
            },
          },
        ]}
      />
    </Card>
  );
}

export function KeywordsCard({
  keywordsRead,
}: {
  keywordsRead: ReadPages<DataOf<'main', 'store.keyword_list'>>;
}) {
  const { t, format } = useWords();
  return (
    <Card
      title={t('productNumbers.keywords.title')}
      level={2}
      note={t('productNumbers.keywords.note')}
      body="flush"
      anchor="keywords"
      footer={
        <Text size="small" tone="dim">
          {t('productNumbers.keywords.footer')}
        </Text>
      }
    >
      <ListReading
        read={keywordsRead}
        empty={<Empty icon="search">{t('productNumbers.keywords.empty')}</Empty>}
      >
        {(items) => (
          <Table
            label={t('productNumbers.keywords.title')}
            rows={items}
            keyOf={({ id }) => id}
            columns={[
              {
                key: 'term',
                head: t('productNumbers.keywords.col_term'),
                share: 1.5,
                cell: (term) => <Text size="small">{term.text}</Text>,
              },
              {
                key: 'store',
                head: t('productNumbers.keywords.col_store'),
                share: 0.9,
                cell: (term) => <Text size="small">{term.store}</Text>,
              },
              {
                key: 'place',
                head: t('productNumbers.keywords.col_place'),
                share: 1.5,
                cell: (term) => {
                  const latest = term.days[0];
                  if (latest === undefined || latest.place === null) {
                    return (
                      <Text size="small" tone="faint">
                        {t('productNumbers.keywords.not_found')}
                      </Text>
                    );
                  }
                  const best = latest.best ?? latest.place;
                  const worst = latest.worst ?? latest.place;
                  return (
                    <Sounding
                      value={latest.place}
                      low={best}
                      high={worst}
                      most={latest.depth ?? 40}
                      says={format.number(latest.place)}
                      range={t('productNumbers.keywords.range_short', {
                        best: format.number(best),
                        worst: format.number(worst),
                      })}
                      label={t('productNumbers.keywords.place_label', {
                        text: term.text,
                        place: latest.place,
                        best,
                        worst,
                      })}
                    />
                  );
                },
              },
              {
                key: 'change',
                head: t('productNumbers.keywords.col_change'),
                numeric: true,
                share: 0.8,
                cell: (term) => {
                  if (term.change === null) return <Text tone="faint">–</Text>;
                  const good =
                    term.change.state === 'better' ? true : term.change.state === 'worse' ? false : null;
                  return (
                    <Delta good={good}>
                      {t(keywordChangeKeys[term.change.state], {
                        places: term.change.places ?? 0,
                      })}
                    </Delta>
                  );
                },
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

const isRawHashTag = (tag: string): boolean => /^[a-z0-9]+-[0-9a-f]{4,}$/i.test(tag);

const formWordKeys = {
  short: 'productNumbers.links.form_short',
  tagged: 'productNumbers.links.form_tagged',
  store_token: 'productNumbers.links.form_store_token',
} as const;

const storeWordKeys = {
  app_store: 'productNumbers.links.store_app_store',
  google_play: 'productNumbers.links.store_google_play',
  chrome_web_store: 'productNumbers.links.store_chrome',
} as const;

type FormWordKey = keyof typeof formWordKeys;
type StoreWordKey = keyof typeof storeWordKeys;

const lookupFormKey = (form: string) =>
  form in formWordKeys ? formWordKeys[form as FormWordKey] : undefined;
const lookupStoreKey = (store: string) =>
  store in storeWordKeys ? storeWordKeys[store as StoreWordKey] : undefined;

export function LinkStatsCard({
  productKey,
  linksRead,
}: {
  productKey: string;
  linksRead: ReadPages<DataOf<'main', 'link.stats'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const renderCount = (
    count: {
      value: number | null;
      why_none: 'not_connected' | 'not_read' | 'withheld' | null;
      floor: number | null;
    } | null,
  ) => {
    if (count === null) {
      return (
        <Text size="small" tone="faint">
          {t('productNumbers.links.not_reported')}
        </Text>
      );
    }
    if (count.value !== null) {
      return (
        <Text size="small" face="mono">
          {format.number(count.value)}
        </Text>
      );
    }
    if (count.why_none === 'withheld') {
      return (
        <Text size="small" tone="faint">
          {t('productNumbers.links.under', { floor: count.floor ?? 5 })}
        </Text>
      );
    }
    if (count.why_none === 'not_connected') {
      return (
        <Text size="small" tone="faint">
          {t('productNumbers.links.not_connected')}
        </Text>
      );
    }
    return (
      <Text size="small" tone="faint">
        {t('productNumbers.links.not_read')}
      </Text>
    );
  };

  return (
    <Card
      title={t('productNumbers.links.title')}
      level={2}
      note={t('productNumbers.links.note')}
      body="flush"
      anchor="link-stats"
      actions={
        <Button
          label={t('productNumbers.open_placements')}
          size="small"
          kind="ghost"
          iconEnd="right"
          href={go.to('Placements', { product: productKey })}
          anchor="open-placements"
        />
      }
      footer={
        <Text size="small" tone="dim">
          {t('productNumbers.links.footer')}
        </Text>
      }
    >
      <ListReading read={linksRead} empty={<Empty icon="link">{t('productNumbers.links.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('productNumbers.links.title')}
            rows={items.map((row) => ({ ...row, id: row.link.id }))}
            keyOf={({ id }) => id}
            minWidth={760}
            columns={[
              {
                key: 'tag',
                head: t('productNumbers.links.col_tag'),
                share: 1.8,
                cell: (row) => {
                  const humanTitle =
                    row.link.placement?.place.name ??
                    row.link.campaign?.name ??
                    row.link.task?.title ??
                    (isRawHashTag(row.link.tag) ? t('productNumbers.links.campaign_link') : row.link.tag);
                  return (
                    <Stack gap={2}>
                      <Text size="small" weight={600}>
                        {humanTitle}
                      </Text>
                      {row.link.task?.title && row.link.task.title !== humanTitle ? (
                        <Text size="tiny" tone="dim">
                          {row.link.task.title}
                        </Text>
                      ) : !isRawHashTag(row.link.tag) && humanTitle !== row.link.tag ? (
                        <Text size="tiny" face="mono" tone="faint">
                          {row.link.tag}
                        </Text>
                      ) : null}
                    </Stack>
                  );
                },
              },
              {
                key: 'channel',
                head: t('productNumbers.links.col_channel'),
                share: 1,
                cell: (row) => {
                  const raw =
                    row.link.channel ??
                    row.link.parameters.utm_source ??
                    row.link.placement?.place.network ??
                    null;
                  const label =
                    raw === null ? '—' : raw.charAt(0).toUpperCase() + raw.slice(1).replaceAll('_', ' ');
                  return (
                    <Text size="small" tone={raw === null ? 'faint' : 'ink'}>
                      {label}
                    </Text>
                  );
                },
              },
              {
                key: 'store',
                head: t('productNumbers.links.col_store'),
                share: 1,
                cell: (row) => {
                  const store = row.link.store;
                  const key = store === null ? undefined : lookupStoreKey(store);
                  return (
                    <Text size="small" tone={store === null ? 'faint' : 'ink'}>
                      {store === null ? '—' : key !== undefined ? t(key) : store.replaceAll('_', ' ')}
                    </Text>
                  );
                },
              },
              {
                key: 'form',
                head: t('productNumbers.links.col_form'),
                share: 0.9,
                cell: (row) => {
                  const key = lookupFormKey(row.link.form);
                  return <Text size="small">{key !== undefined ? t(key) : row.link.form}</Text>;
                },
              },
              {
                key: 'clicks',
                head: t('productNumbers.links.col_clicks'),
                numeric: true,
                share: 0.75,
                cell: (row) => renderCount(row.clicks),
              },
              {
                key: 'visits',
                head: t('productNumbers.links.col_visits'),
                numeric: true,
                share: 0.75,
                cell: (row) => renderCount(row.visits),
              },
              {
                key: 'installs',
                head: t('productNumbers.links.col_installs'),
                numeric: true,
                share: 0.75,
                cell: (row) => renderCount(row.installs),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
