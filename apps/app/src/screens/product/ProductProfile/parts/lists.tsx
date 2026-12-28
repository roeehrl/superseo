/**
 * The two lists that nothing can switch off, among the eight checks that every version of every draft passes in
 * their order (23 section 2).
 */

import { guardrailCheckSchema } from '@superseo/api-contract/manifest/guardrails';
import { checkWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Icon, List, ListRow, Mono, Row, Stack, Text } from '@superseo/ui';

const { useReadPages, useGo } = screenHooks('ProductProfile');

export function TwoLists({
  product,
  factsStopped,
  neverSayStopped,
}: {
  product: Product;
  /** Drafts of the last 28 days. Null: it was not read yet. */
  factsStopped: number | null;
  neverSayStopped: number | null;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const flagged = useReadPages(
    'draft.list',
    { product_id: product.id, states: ['flagged'], limit: 200 },
    { events: ['draft.*'] },
  );
  const isWhole = useEveryPage(flagged);
  const stoppedBy: Partial<Record<string, number | null>> = {
    fact_sheet: factsStopped,
    never_say: neverSayStopped,
  };
  const title = t('productProfile.lists.title');
  return (
    <Card
      title={title}
      level={2}
      anchor="two-lists"
      footer={
        <Row wrap gap={12}>
          <Text size="small" tone="dim">
            {t('productProfile.lists.back')}
          </Text>
          <Button
            label={t('productProfile.lists.work')}
            size="small"
            kind="ghost"
            href={go.to('Runs', { product: product.key })}
            anchor="open-runs"
          />
        </Row>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productProfile.lists.about')}
        </Text>
        <List label={title}>
          {guardrailCheckSchema.options.map((check, at, all) => {
            const isLocked = check in stoppedBy;
            const stopped = stoppedBy[check];
            return (
              <ListRow
                key={check}
                title={checkWord(locale, check)}
                last={at === all.length - 1}
                selected={isLocked}
                lead={
                  <Row gap={6}>
                    <Mono size="tiny" tone="faint">
                      {format.number(at + 1)}
                    </Mono>
                    {isLocked ? <Icon name="lock" size={12} /> : null}
                  </Row>
                }
                trail={
                  stopped == null ? (
                    <Text size="small" face="mono" tone="faint">
                      {t('productProfile.lists.not_counted')}
                    </Text>
                  ) : (
                    <Text size="small" face="mono" tone={stopped === 0 ? 'faint' : 'watch'}>
                      {t('productProfile.lists.stopped', { count: stopped })}
                    </Text>
                  )
                }
              />
            );
          })}
        </List>
        <ListReading read={flagged} empty={null}>
          {() => null}
        </ListReading>
        <Text size="small" tone="faint">
          {[
            t('productProfile.lists.window'),
            ...(isWhole ? [t('productProfile.lists.now', { count: flagged.items.length })] : []),
          ].join(' ')}
        </Text>
      </Stack>
    </Card>
  );
}
