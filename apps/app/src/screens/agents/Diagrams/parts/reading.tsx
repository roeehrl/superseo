/** What the drawing says: up to three insights from insight.list. Chapter 18b section 2.6. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, List, ListRow, Tag, Text } from '@superseo/ui';
import { rungWords } from './shared.ts';

const { useGo } = screenHooks('Diagrams');

export function DiagramReadingCard({
  insightsRead,
  productKey,
}: {
  insightsRead: Read<DataOf<'main', 'insight.list'>>;
  productKey: string;
}) {
  const { t } = useWords();
  const go = useGo();

  return (
    <Card
      level={2}
      title={t('diagrams.reading.title')}
      body="flush"
      anchor="reading"
      actions={
        <Button
          size="small"
          kind="ghost"
          label={t('diagrams.reading.open_insights')}
          href={go.to('Insights', { product: productKey })}
        />
      }
    >
      <Reading read={insightsRead}>
        {(data) => {
          const top = data.items.slice(0, 3);
          if (top.length === 0) {
            return <Empty>{t('diagrams.reading.empty')}</Empty>;
          }
          return (
            <List label={t('diagrams.reading.title')}>
              {top.map((item) => (
                <ListRow
                  key={item.id}
                  title={item.sentence}
                  meta={
                    item.mechanism ? (
                      <Text size="small" tone="dim">
                        {item.mechanism}
                      </Text>
                    ) : undefined
                  }
                  trail={item.rung !== null ? <Tag>{t(rungWords[item.rung])}</Tag> : undefined}
                />
              ))}
            </List>
          );
        }}
      </Reading>
    </Card>
  );
}
