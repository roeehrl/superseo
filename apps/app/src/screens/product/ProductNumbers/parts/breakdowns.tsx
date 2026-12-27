/** Breakdowns for ProductNumbers: tracked store keywords and tagged campaign links. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Delta, Empty, Table, Text } from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { keywordChangeKeys } from './helpers.ts';

const { useGo } = screenHooks('ProductNumbers');

export function KeywordsCard({ keywordsRead }: { keywordsRead: Read<DataOf<'main', 'store.keyword_list'>> }) {
  const { t } = useWords();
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
      <Reading read={keywordsRead}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty icon="search">{t('productNumbers.keywords.empty')}</Empty>
          ) : (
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
                        says={String(latest.place)}
                        range={`${best}–${worst}`}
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
          )
        }
      </Reading>
    </Card>
  );
}

export function LinkStatsCard({
  productKey,
  linksRead,
}: {
  productKey: string;
  linksRead: Read<DataOf<'main', 'link.stats'>>;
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
      <Reading read={linksRead}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty icon="link">{t('productNumbers.links.empty')}</Empty>
          ) : (
            <Table
              label={t('productNumbers.links.title')}
              rows={items.map((row) => ({ ...row, id: row.link.id }))}
              keyOf={({ id }) => id}
              columns={[
                {
                  key: 'tag',
                  head: t('productNumbers.links.col_tag'),
                  share: 1.4,
                  cell: (row) => (
                    <Text size="small" face="mono">
                      {row.link.tag}
                    </Text>
                  ),
                },
                {
                  key: 'form',
                  head: t('productNumbers.links.col_form'),
                  cell: (row) => <Text size="small">{row.link.form}</Text>,
                },
                {
                  key: 'clicks',
                  head: t('productNumbers.links.col_clicks'),
                  numeric: true,
                  cell: (row) => renderCount(row.clicks),
                },
                {
                  key: 'visits',
                  head: t('productNumbers.links.col_visits'),
                  numeric: true,
                  cell: (row) => renderCount(row.visits),
                },
                {
                  key: 'installs',
                  head: t('productNumbers.links.col_installs'),
                  numeric: true,
                  cell: (row) => renderCount(row.installs),
                },
              ]}
            />
          )
        }
      </Reading>
    </Card>
  );
}
