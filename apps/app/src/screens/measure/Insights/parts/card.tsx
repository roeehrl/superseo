/** One insight card in the feed. Chapter 18a §12.3. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Cols,
  Grow,
  Link,
  Note,
  Panel,
  ProductDot,
  productColor,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import {
  ConfidenceLadder,
  type InsightRow,
  insightStateChip,
  insightStateWords,
  type RevisionRow,
  revisionStateWordKey,
  rungChipState,
  rungWords,
  surfaceWordKey,
} from './shared.tsx';

const { useAct, useGo } = screenHooks('Insights');

export function InsightCard({
  insight,
  product,
  revision,
  isSelected,
  onSelect,
  onDispute,
  onRemind,
  onDone,
}: {
  insight: InsightRow;
  product: Product | undefined;
  revision: RevisionRow | undefined;
  isSelected: boolean;
  onSelect: () => void;
  onDispute: () => void;
  onRemind: () => void;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const dismiss = useAct('insight.dismiss', {
    refresh: ['insight.list', 'insight.get'],
    onDone: () => onDone(t('insights.dismiss_done')),
  });
  const discuss = useAct('chat.thread_open', {
    onDone: (opened) => go('Chats', { thread: opened.thread_id }),
  });

  const surfaceKey = surfaceWordKey(insight.surface);
  const surfaceLabel = surfaceKey === null ? insight.surface : t(surfaceKey);
  const title = product === undefined ? surfaceLabel : `${product.name} · ${surfaceLabel}`;
  const hasRevisedSlot = insight.slots.some((slot) => slot.was_revised);
  const isActionable = insight.state === 'new' || insight.state === 'disputed';

  return (
    <Card
      level={2}
      anchor={`insight-${insight.id}`}
      edge={isSelected ? 'sea' : insight.state === 'disputed' ? 'foul' : 'line'}
      title={title}
      actions={
        <Row wrap gap={8}>
          {product === undefined ? null : <ProductDot color={productColor(product.place)} />}
          {insight.rung === null ? (
            <Chip state="plain">{t('insights.confidence.fact')}</Chip>
          ) : (
            <Chip state={rungChipState[insight.rung]}>{t(rungWords[insight.rung])}</Chip>
          )}
          <Chip state={insightStateChip[insight.state]}>{t(insightStateWords[insight.state])}</Chip>
          <Button
            label={t('insights.card.open_detail')}
            size="small"
            kind="ghost"
            onPress={onSelect}
            anchor={`insight-open-${insight.id}`}
          />
        </Row>
      }
      footer={
        <Row wrap gap={8}>
          {insight.saved_by === null ? null : <ActorName actor={insight.saved_by} />}
          <Text size="tiny" face="mono" tone="faint">
            {format.dateTime(insight.created_at)}
          </Text>
          <Grow />
          <Button
            label={t('insights.card.open_numbers')}
            size="small"
            kind="ghost"
            href={
              product === undefined ? go.to('Numbers', {}) : go.to('ProductNumbers', { product: product.key })
            }
          />
          {insight.campaign_id === null || product === undefined ? null : (
            <Button
              label={t('insights.card.open_campaign')}
              size="small"
              kind="ghost"
              href={go.to('Campaign', { product: product.key, campaign: insight.campaign_id })}
            />
          )}
        </Row>
      }
    >
      <Stack gap={12}>
        <Text size="large" weight={600}>
          {insight.sentence}
        </Text>

        {hasRevisedSlot ? <Note state="watch" icon="alert" title={t('insights.card.revised_mark')} /> : null}

        {insight.state === 'disputed' && insight.objection !== null ? (
          <Note state="foul" title={t('insights.card.objection')}>
            {insight.objection}
          </Note>
        ) : null}

        {insight.state === 'superseded' && insight.superseded_by !== null ? (
          <Note
            state="plain"
            title={t('insights.card.superseded_by')}
            actions={
              <RecordLink kind="insights" id={insight.superseded_by}>
                {t('insights.card.open_detail')}
              </RecordLink>
            }
          />
        ) : null}

        {insight.mechanism === '' && insight.evidence.length === 0 ? (
          <Stack gap={6}>
            <Text size="label" face="mono" tone="faint">
              {t('insights.card.how_sure')}
            </Text>
            <ConfidenceLadder
              rung={insight.rung}
              confidence={insight.confidence}
              anchor={`confidence-${insight.id}`}
            />
            <Text size="small" tone="dim">
              {insight.confidence_reason}
            </Text>
          </Stack>
        ) : (
          <Cols min={240} gap={16}>
            <Stack gap={6}>
              <Text size="label" face="mono" tone="faint">
                {t('insights.card.how_sure')}
              </Text>
              <ConfidenceLadder
                rung={insight.rung}
                confidence={insight.confidence}
                anchor={`confidence-${insight.id}`}
              />
              <Text size="small" tone="dim">
                {insight.confidence_reason}
              </Text>
            </Stack>
            <Stack gap={8}>
              {insight.mechanism === '' ? null : (
                <Stack gap={4}>
                  <Text size="label" face="mono" tone="faint">
                    {t('insights.card.why_happens')}
                  </Text>
                  <Text size="small">{insight.mechanism}</Text>
                </Stack>
              )}
              {insight.evidence.length === 0 ? null : (
                <Stack gap={4}>
                  <Text size="label" face="mono" tone="faint">
                    {t('insights.card.evidence')}
                  </Text>
                  <Row wrap gap={8}>
                    {insight.evidence.slice(0, 4).map((ref) => {
                      const metricKey = ref.split('?')[0] ?? ref;
                      if (ref.startsWith('check:')) {
                        return (
                          <Text key={ref} size="tiny" tone="dim">
                            {t('insights.detail.evidence_check')}
                          </Text>
                        );
                      }
                      if (ref.startsWith('experiment:')) {
                        return (
                          <Text key={ref} size="tiny" tone="dim">
                            {t('insights.detail.evidence_experiment')}
                          </Text>
                        );
                      }
                      return (
                        <Link
                          key={ref}
                          size="small"
                          href={go.to('NumberLineage', {
                            metric: metricKey,
                            ...(product === undefined ? {} : { product: product.key }),
                          })}
                        >
                          {metricKey}
                        </Link>
                      );
                    })}
                  </Row>
                </Stack>
              )}
            </Stack>
          </Cols>
        )}

        {revision !== undefined || insight.revision_id !== null ? (
          <Panel>
            <Row wrap gap={12}>
              <Stack gap={2} grow>
                {revision !== undefined ? (
                  <>
                    <Text size="label" face="mono" tone="magenta">
                      {`${t('insights.card.leads_revision')} · ${t(revisionStateWordKey(revision.state))}`}
                    </Text>
                    <Text weight={600}>{revision.subject}</Text>
                    {revision.state === 'proposed' &&
                    !revision.discards_campaign &&
                    revision.answer_by !== null &&
                    revision.default_action !== 'wait' ? (
                      <Text size="small" tone="dim">
                        {t('insights.card.default_accept', { at: format.dateTime(revision.answer_by) })}
                      </Text>
                    ) : revision.state === 'proposed' ? (
                      <Text size="small" tone="dim">
                        {t('insights.card.waits_for_you')}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text size="label" face="mono" tone="magenta">
                    {t('insights.card.leads_revision')}
                  </Text>
                )}
              </Stack>
              <Button
                label={t('insights.card.open_revision')}
                kind="ink"
                size="small"
                iconEnd="arrow"
                href={go.to('Revision', { revision: revision?.id ?? insight.revision_id ?? '' })}
                anchor={`open-revision-${insight.id}`}
              />
            </Row>
          </Panel>
        ) : null}

        <Row wrap gap={8}>
          <ActButton
            act={discuss}
            input={{
              anchor: { kind: 'insight', id: insight.id },
              product_id: insight.product_id,
              title: insight.sentence.slice(0, 120),
            }}
            label={t('insights.discuss')}
            icon="chat"
            size="small"
            anchor={`discuss-${insight.id}`}
            elsewhere
          />
          {isActionable ? (
            <>
              <Button
                label={t('insights.dispute')}
                size="small"
                onPress={onDispute}
                anchor={`dispute-${insight.id}`}
              />
              <ActButton
                act={dismiss}
                input={{ insight_id: insight.id }}
                label={t('insights.dismiss')}
                size="small"
                kind="ghost"
                anchor={`dismiss-${insight.id}`}
                elsewhere
              />
            </>
          ) : null}
          <Button
            label={t('insights.remind')}
            size="small"
            kind="ghost"
            icon="bell"
            onPress={onRemind}
            anchor={`remind-${insight.id}`}
          />
        </Row>
        <ActAnswer act={dismiss} label={t('insights.dismiss')} />
        <ActAnswer act={discuss} label={t('insights.discuss')} />
      </Stack>
    </Card>
  );
}
