/** The confirmed facts that may be said in public: those of the brief first, then the rest of the sheet. */
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Empty, List, ListGroup, ListRow, Stack, Text } from '@superseo/ui';
import { noonOf, type Version } from './brief.ts';

const { useReadPages, useGo } = screenHooks('Brief');

export function FactsToUse({ productId, version }: { productId: string; version: Version | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const products = useProducts();
  const facts = useReadPages(
    'fact.list',
    { product_id: productId, states: ['confirmed'], limit: 50 },
    { events: ['product.*', 'draft.*'] },
  );
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === productId) : undefined;
  const picked = new Set(version?.facts_used.flatMap(({ fact_id }) => (fact_id === null ? [] : [fact_id])));
  const may = facts.items.filter(({ is_public }) => is_public);
  const groups = [
    [t('brief.facts.for'), may.filter(({ id }) => picked.has(id))] as const,
    [t('brief.facts.rest'), may.filter(({ id }) => !picked.has(id))] as const,
  ].filter(([, items]) => items.length > 0);
  return (
    <Card
      title={t('brief.facts.title')}
      body="flush"
      actions={
        product === undefined ? null : (
          <Button
            label={t('brief.facts.sheet')}
            kind="ghost"
            size="small"
            iconEnd="right"
            href={go.to('ProductProfile', { product: product.key })}
          />
        )
      }
      footer={
        <Stack gap={8} grow>
          <Text size="small" tone="dim">
            {t('brief.facts.only')}
          </Text>
          {facts.hasMore ? (
            <Button
              label={t('brief.facts.more')}
              size="small"
              anchor="more-facts"
              busy={facts.isReadingMore}
              onPress={facts.more}
            />
          ) : null}
        </Stack>
      }
    >
      <ListReading read={facts} empty={<Empty>{t('brief.facts.none')}</Empty>}>
        {() =>
          may.length === 0 ? (
            <Empty>{t('brief.facts.none')}</Empty>
          ) : (
            <List label={t('brief.facts.title')}>
              {groups.flatMap(([label, items]) => [
                <ListGroup key={label} label={label} count={format.number(items.length)} />,
                ...items.map(({ id, statement, confirmed, valid_until, source }) => (
                  <ListRow
                    key={id}
                    top
                    anchor={`fact-${id}`}
                    title={statement}
                    meta={
                      <Text size="small" tone="faint">
                        {[
                          ...(confirmed === null
                            ? []
                            : [t('brief.facts.dated', { day: format.date(confirmed.at) })]),
                          ...(valid_until === null
                            ? []
                            : [t('brief.facts.until', { day: format.date(noonOf(valid_until)) })]),
                          ...(source.changed_at === null ? [] : [t('brief.facts.changed')]),
                        ].join(' · ')}
                      </Text>
                    }
                    trail={<CopyButton text={statement} label={t('brief.facts.copy')} />}
                  />
                )),
              ])}
            </List>
          )
        }
      </ListReading>
    </Card>
  );
}
