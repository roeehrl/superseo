/** Opened insight detail view: evidence, lineage links, reading window, and actions. Chapter 18a §12.3. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RecordLink } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Chip, Facts, List, ListRow, Note, Panel, Row, Stack, Tag, Text } from '@superseo/ui';
import {
  ConfidenceLadder,
  type InsightRow,
  insightStateChip,
  insightStateWords,
  kindWordKey,
  revisionStateWordKey,
  surfaceWordKey,
} from './shared.tsx';

const { useRead, useAct, useGo } = screenHooks('Insights');

function lineageParamsOf(lineage: string, productKey: string | undefined) {
  const [metric = '', query = ''] = lineage.split('?');
  const search = new URLSearchParams(query);
  const from = search.get('from');
  const to = search.get('to');
  const window: '28d' | `${string}..${string}` = from !== null && to !== null ? `${from}..${to}` : '28d';
  return {
    ...(metric === '' ? {} : { metric }),
    ...(productKey === undefined ? {} : { product: productKey }),
    window,
  };
}

export function InsightDetailCard({
  insightId,
  products,
  onClose,
  onDispute,
  onRemind,
  onDone,
}: {
  insightId: string;
  products: readonly Product[];
  onClose: () => void;
  onDispute: () => void;
  onRemind: (insight: InsightRow) => void;
  onDone: (message: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const detail = useRead('insight.get', { insight_id: insightId }, { events: ['insight.*', 'revision.*'] });
  const revisions = useRead(
    'revision.list',
    { insight_id: insightId, limit: 20 },
    { events: ['revision.*'] },
  );
  const dismiss = useAct('insight.dismiss', {
    refresh: ['insight.list', 'insight.get'],
    onDone: () => onDone(t('insights.dismiss_done')),
  });
  const discuss = useAct('chat.thread_open', {
    onDone: (opened) => go.to('Chats', { thread: opened.thread_id }),
  });

  return (
    <Card
      level={2}
      edge="sea"
      title={t('insights.detail.title')}
      anchor="insight-detail"
      actions={
        <Button
          label={t('insights.card.close_detail')}
          size="small"
          kind="ghost"
          icon="x"
          onPress={onClose}
        />
      }
    >
      <Reading read={detail}>
        {(item) => {
          const product = products.find((p) => p.id === item.product_id);
          const surfaceKey = surfaceWordKey(item.surface);
          const surfaceLabel = surfaceKey === null ? item.surface : t(surfaceKey);
          const kindKey = kindWordKey(item.kind);
          const isActionable = item.state === 'new' || item.state === 'disputed';
          const outsideByExperiment = new Map<string, (typeof detail.outside)[number]>();
          const matchedSources = new Set<string>();
          for (const ev of item.evidence_opened) {
            if (ev.kind === 'experiment' && ev.experiment !== null && ev.experiment.has_result) {
              const found = detail.outside.find((o) => o.source.includes(ev.experiment?.id ?? ''));
              if (found !== undefined) {
                outsideByExperiment.set(ev.experiment.id, found);
                matchedSources.add(found.source);
              }
            }
          }
          const remainingOutside = detail.outside.filter((o) => !matchedSources.has(o.source));
          const evidenceLabel = (ev: (typeof item.evidence_opened)[number]) =>
            ev.kind === 'value'
              ? t('insights.detail.evidence_value')
              : ev.kind === 'check'
                ? t('insights.detail.evidence_check')
                : t('insights.detail.evidence_experiment');
          return (
            <Stack gap={16}>
              <Row wrap gap={8}>
                <Chip state={insightStateChip[item.state]}>{t(insightStateWords[item.state])}</Chip>
                <Tag>{surfaceLabel}</Tag>
                <Tag>{kindKey === null ? item.kind : t(kindKey)}</Tag>
                {item.run_id === null ? null : (
                  <Button
                    label={t('insights.card.show_work')}
                    size="small"
                    kind="ghost"
                    iconEnd="right"
                    href={go.to('RunDetail', { run: item.run_id })}
                  />
                )}
              </Row>

              <Text size="large" weight={600}>
                {item.sentence}
              </Text>

              <ConfidenceLadder rung={item.rung} confidence={item.confidence} anchor="confidence" />
              <Text size="small" tone="dim">
                {item.confidence_reason}
              </Text>

              {item.mechanism === '' ? null : (
                <Panel>
                  <Stack gap={4}>
                    <Text size="label" face="mono" tone="faint">
                      {t('insights.card.why_happens')}
                    </Text>
                    <Text size="small">{item.mechanism}</Text>
                  </Stack>
                </Panel>
              )}

              {item.slots.length === 0 ? null : (
                <Stack gap={8}>
                  <Text size="label" face="mono" tone="faint">
                    {t('insights.detail.slots')}
                  </Text>
                  <List label={t('insights.detail.slots')}>
                    {item.slots.map((slot) => (
                      <ListRow
                        key={slot.slot}
                        title={`${slot.slot}: ${slot.text}`}
                        meta={
                          <Row wrap gap={6}>
                            <Text size="tiny" face="mono" tone="faint">
                              {slot.lineage.split('?')[0] ?? slot.lineage}
                            </Text>
                            {slot.was_revised ? (
                              <Chip state="watch">{t('insights.detail.slot_revised')}</Chip>
                            ) : null}
                            {slot.number === null ? (
                              <Chip state="plain">{t('insights.detail.slot_missing')}</Chip>
                            ) : null}
                          </Row>
                        }
                        trail={
                          <Button
                            label={t('insights.card.open_lineage')}
                            size="small"
                            kind="ghost"
                            href={go.to('NumberLineage', lineageParamsOf(slot.lineage, product?.key))}
                          />
                        }
                      />
                    ))}
                  </List>
                </Stack>
              )}

              <Stack gap={8}>
                <Text size="label" face="mono" tone="faint">
                  {t('insights.detail.evidence')}
                </Text>
                {item.evidence_opened.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('insights.detail.evidence_empty')}
                  </Text>
                ) : (
                  <List label={t('insights.detail.evidence')}>
                    {item.evidence_opened.map((ev, index) => {
                      const experimentOutside =
                        ev.kind === 'experiment' && ev.experiment !== null && ev.experiment.has_result
                          ? outsideByExperiment.get(ev.experiment.id)
                          : undefined;
                      return (
                        <ListRow
                          key={ev.reference}
                          anchor={`evidence-${index}`}
                          title={
                            ev.kind === 'value' && ev.value !== null
                              ? `${ev.value.name} · ${ev.value.source}`
                              : ev.kind === 'check' && ev.check !== null
                                ? ev.check.description
                                : ev.kind === 'experiment' && ev.experiment !== null
                                  ? `${ev.experiment.store} · ${ev.experiment.element}`
                                  : t('insights.detail.evidence_missing')
                          }
                          meta={
                            ev.kind === 'experiment' && ev.experiment !== null && !ev.experiment.has_result
                              ? ev.experiment.read_after === null
                                ? evidenceLabel(ev)
                                : t('insights.detail.experiment_reads_after', {
                                    day: format.day(ev.experiment.read_after),
                                  })
                              : ev.kind === 'experiment' && ev.experiment !== null && ev.experiment.has_result
                                ? t('insights.detail.experiment_has_result')
                                : ev.kind === 'value'
                                  ? (ev.reference.split('?')[0] ?? evidenceLabel(ev))
                                  : evidenceLabel(ev)
                          }
                          trail={
                            ev.kind === 'value' ? (
                              <Button
                                label={t('insights.card.open_lineage')}
                                size="small"
                                kind="ghost"
                                href={go.to('NumberLineage', lineageParamsOf(ev.reference, product?.key))}
                              />
                            ) : null
                          }
                        >
                          {experimentOutside === undefined ? null : (
                            <Outside text={experimentOutside} anchor={`experiment-outside-${index}`} />
                          )}
                        </ListRow>
                      );
                    })}
                  </List>
                )}
                {remainingOutside.length === 0 ? null : (
                  <Stack gap={8}>
                    <Text size="label" face="mono" tone="faint">
                      {t('insights.detail.outside_results')}
                    </Text>
                    {remainingOutside.map((entry, idx) => (
                      <Outside key={`${entry.source}-${idx}`} text={entry} anchor={`outside-${idx}`} />
                    ))}
                  </Stack>
                )}
              </Stack>

              {item.other_explanations.length === 0 ? null : (
                <Stack gap={6}>
                  <Text size="label" face="mono" tone="faint">
                    {t('insights.detail.other_explanations')}
                  </Text>
                  {item.other_explanations.map((line) => (
                    <Text key={line} size="small" tone="dim">
                      {line}
                    </Text>
                  ))}
                </Stack>
              )}

              {item.reading === null ? null : (
                <Facts
                  items={[
                    {
                      key: 'window',
                      term: t('insights.detail.reading_window'),
                      value: t('insights.detail.reading_range', {
                        from: format.day(item.reading.block_start),
                        to: format.day(item.reading.block_end),
                      }),
                    },
                    ...(item.reading.missing_metrics.length === 0
                      ? []
                      : [
                          {
                            key: 'missing',
                            term: t('insights.detail.reading_late_metrics'),
                            value: format.list(item.reading.missing_metrics),
                          },
                        ]),
                  ]}
                />
              )}

              {item.disputed === null ? null : (
                <Note
                  state="foul"
                  title={t('insights.card.disputed_at', { at: format.dateTime(item.disputed.at) })}
                >
                  {item.objection ?? undefined}
                </Note>
              )}
              {item.dismissed === null ? null : (
                <Note
                  state="plain"
                  title={t('insights.card.dismissed_at', { at: format.dateTime(item.dismissed.at) })}
                />
              )}

              <Stack gap={8}>
                <Text size="label" face="mono" tone="faint">
                  {t('insights.detail.revisions')}
                </Text>
                <Reading read={revisions}>
                  {({ items }) =>
                    items.length === 0 ? (
                      <Text size="small" tone="dim">
                        {t('insights.detail.revisions_empty')}
                      </Text>
                    ) : (
                      <List label={t('insights.detail.revisions')}>
                        {items.map((rev) => (
                          <ListRow
                            key={rev.id}
                            title={rev.subject}
                            trail={
                              <Chip state={rev.state === 'applied' ? 'fair' : 'plain'}>
                                {t(revisionStateWordKey(rev.state))}
                              </Chip>
                            }
                          >
                            <RecordLink kind="revisions" id={rev.id}>
                              {t('insights.card.open_revision')}
                            </RecordLink>
                          </ListRow>
                        ))}
                      </List>
                    )
                  }
                </Reading>
              </Stack>

              <Row wrap gap={8}>
                <ActButton
                  act={discuss}
                  input={{
                    anchor: { kind: 'insight', id: item.id },
                    product_id: item.product_id,
                    title: item.sentence.slice(0, 120),
                  }}
                  label={t('insights.discuss')}
                  icon="chat"
                  elsewhere
                />
                {isActionable ? (
                  <>
                    <Button label={t('insights.dispute')} onPress={onDispute} />
                    <ActButton
                      act={dismiss}
                      input={{ insight_id: item.id }}
                      label={t('insights.dismiss')}
                      kind="ghost"
                      elsewhere
                    />
                  </>
                ) : null}
                <Button
                  label={t('insights.remind')}
                  icon="bell"
                  kind="ghost"
                  onPress={() => onRemind(item)}
                />
                {product === undefined ? null : (
                  <Button
                    label={t('insights.card.open_numbers')}
                    kind="ghost"
                    href={go.to('ProductNumbers', { product: product.key })}
                  />
                )}
              </Row>
              <ActAnswer act={dismiss} label={t('insights.dismiss')} />
              <ActAnswer act={discuss} label={t('insights.discuss')} />
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
