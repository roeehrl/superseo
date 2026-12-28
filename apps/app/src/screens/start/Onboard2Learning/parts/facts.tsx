/** Proposed facts list for Onboard2Learning (18a §7.3). */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, useWords } from '@superseo/screens/define';
import { Card, Chip, Dot, Empty, List, ListRow, Text } from '@superseo/ui';

type FactPage = DataOf<'main', 'fact.list'>;

export function FoundFactsCard({ facts }: { facts: ReadPages<FactPage> }) {
  const { t, format } = useWords();
  return (
    <Card
      title={t('onboard2Learning.facts.title')}
      level={2}
      note={t('onboard2Learning.facts.note')}
      body="flush"
      footer={t('onboard2Learning.facts.footer')}
    >
      <ListReading read={facts} empty={<Empty icon="doc">{t('onboard2Learning.facts.empty')}</Empty>}>
        {(items) => (
          <List label={t('onboard2Learning.facts.title')}>
            {items.map((fact, index) => {
              const sourceParts = [
                ...(fact.source.place !== null ? [fact.source.place] : []),
                ...(fact.source.url !== null ? [fact.source.url] : []),
                format.dateTime(fact.proposed.at),
              ];
              return (
                <ListRow
                  key={fact.id}
                  anchor={`fact-row-${fact.id}`}
                  top
                  last={index === items.length - 1}
                  lead={<Dot state="sea" />}
                  title={fact.statement}
                  meta={
                    sourceParts.length > 0 ? (
                      <Text size="tiny" face="mono" tone="faint">
                        {sourceParts.join(' · ')}
                      </Text>
                    ) : undefined
                  }
                  trail={<Chip state="sea">{t('onboard2Learning.facts.proposed')}</Chip>}
                />
              );
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
