/** Aside cards & modals for ProductNumbers: collectors, gaps, add mark, and paid collection (DANGER). */
import { routeWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, NotRefreshed } from '@superseo/screens/answer';
import type { Read, ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { dayIn } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Field,
  Input,
  Modal,
  Note,
  RouteChip,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
  Waiting,
} from '@superseo/ui';
import { useState } from 'react';
import { collectorStateKeys, type MetricSource } from './helpers.ts';

const { useAct, useForm, useGo } = screenHooks('ProductNumbers');

const standingState = {
  healthy: 'fair',
  late: 'watch',
  at_risk: 'foul',
  waits: 'magenta',
  off: 'plain',
} as const;

export function CollectorsCard({
  sourcesRead,
  runsRead,
  isArchived = false,
  onOpenPaid,
  onDone,
}: {
  sourcesRead: ReadPages<DataOf<'main', 'metric.source_list'>>;
  runsRead: Read<DataOf<'main', 'metric.runs'>>;
  isArchived?: boolean;
  onOpenPaid: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const collect = useAct('metric.collect', {
    refresh: ['metric.source_list', 'metric.runs', 'metric.query'],
    onDone: () => onDone(t('productNumbers.collect_started')),
  });
  const toggle = useAct('metric.source_set', {
    refresh: ['metric.source_list', 'metric.query'],
    onDone: (data) =>
      onDone(
        data.is_on ? t('productNumbers.collectors.turned_on') : t('productNumbers.collectors.turned_off'),
      ),
  });

  const lastRunBySource = new Map<string, string>();
  if (runsRead.state === 'ready') {
    for (const run of runsRead.data.items) {
      if (!lastRunBySource.has(run.metric_source_id)) {
        lastRunBySource.set(run.metric_source_id, run.created_at);
      }
    }
  }

  return (
    <Card
      title={t('productNumbers.collectors.title')}
      level={2}
      note={t('productNumbers.collectors.note')}
      anchor="collectors"
      actions={
        <Row wrap gap={8}>
          <Button
            label={t('productNumbers.collectors.paid_button')}
            size="small"
            disabled={isArchived}
            reason={isArchived ? t('productNumbers.archived.about') : undefined}
            onPress={onOpenPaid}
            anchor="open-paid-collect"
          />
          <Button
            label={t('productNumbers.open_connections')}
            size="small"
            kind="ghost"
            iconEnd="right"
            href={go.to('Connections', {})}
          />
        </Row>
      }
      footer={
        <Text size="small" tone="dim">
          {t('productNumbers.collectors.footer')}
        </Text>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={collect} label={t('productNumbers.collectors.title')} />
        <ActAnswer act={toggle} label={t('productNumbers.collectors.title')} />
        <ListReading
          read={sourcesRead}
          empty={
            <Text size="small" tone="dim">
              {t('productNumbers.collectors.empty')}
            </Text>
          }
        >
          {(items) => (
            <Stack gap={12}>
              {items.map((one) => {
                const lastAt = lastRunBySource.get(one.id) ?? one.last_run?.created_at ?? null;
                return (
                  <Stack key={one.id} gap={4} anchor={`collector-${one.id}`}>
                    <Row wrap gap={8}>
                      <Text weight={600}>{one.source_name}</Text>
                      <RouteChip route={one.route}>{routeWord(locale, one.route)}</RouteChip>
                      <Chip state={standingState[one.standing]}>{t(collectorStateKeys[one.standing])}</Chip>
                    </Row>
                    <Text size="small" tone="dim">
                      {one.schedule_text}
                    </Text>
                    <Text size="tiny" face="mono" tone="faint">
                      {lastAt === null
                        ? t('productNumbers.collectors.never')
                        : t('productNumbers.collectors.last_run', {
                            at: format.dateTime(lastAt),
                          })}
                    </Text>
                    {one.source_keeps !== null && one.days_lost_from !== null ? (
                      <Text size="tiny" tone="foul">
                        {t('productNumbers.collectors.keeps_warn', {
                          keeps: one.source_keeps,
                          day: format.day(one.days_lost_from),
                        })}
                      </Text>
                    ) : null}
                    <Row wrap gap={8}>
                      {one.needs === 'repair' ? (
                        one.handoff_session_id !== null ? (
                          <Button
                            label={t('productNumbers.open_session')}
                            size="small"
                            kind="ink"
                            href={go.to('BrowserSession', { session: one.handoff_session_id })}
                          />
                        ) : (
                          <Button
                            label={t('productNumbers.open_connections')}
                            size="small"
                            kind="ink"
                            href={go.to('Connections', {})}
                          />
                        )
                      ) : null}
                      {one.is_paid ? (
                        <Button
                          label={t('productNumbers.collect_paid_action')}
                          size="small"
                          disabled={isArchived}
                          reason={isArchived ? t('productNumbers.archived.about') : undefined}
                          onPress={onOpenPaid}
                          anchor={`paid-${one.id}`}
                        />
                      ) : (
                        <ActButton
                          act={collect}
                          input={{ metric_source_id: one.id }}
                          label={t('productNumbers.collectors.collect_one', {
                            source: one.source_name,
                          })}
                          size="small"
                          disabled={isArchived}
                          reason={isArchived ? t('productNumbers.archived.about') : undefined}
                          elsewhere
                          anchor={`collect-${one.id}`}
                        />
                      )}
                      <ActButton
                        act={toggle}
                        input={{ metric_source_id: one.id, is_on: !one.is_on }}
                        label={
                          one.is_on
                            ? t('productNumbers.collectors.turn_off', {
                                source: one.source_name,
                              })
                            : t('productNumbers.collectors.turn_on', {
                                source: one.source_name,
                              })
                        }
                        size="small"
                        kind="ghost"
                        disabled={isArchived}
                        reason={isArchived ? t('productNumbers.archived.about') : undefined}
                        elsewhere
                        anchor={`toggle-${one.id}`}
                      />
                    </Row>
                  </Stack>
                );
              })}
            </Stack>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function GapsCard({ sourcesRead }: { sourcesRead: ReadPages<DataOf<'main', 'metric.source_list'>> }) {
  const { t } = useWords();
  const go = useGo();
  const notConnected = sourcesRead.beside?.not_connected ?? [];
  return (
    <Card title={t('productNumbers.gaps.title')} level={2} anchor="gaps">
      {sourcesRead.state === 'loading' ? (
        <Waiting label={t('page.opening')} />
      ) : sourcesRead.state === 'refused' && sourcesRead.refusal !== null ? (
        <Note state="foul" title={sourcesRead.refusal.next?.text ?? t('productNumbers.gaps.empty')} />
      ) : sourcesRead.state === 'failed' ? (
        <Button label={t('fault.retry')} size="small" onPress={sourcesRead.retry} />
      ) : (
        <Stack gap={12}>
          <NotRefreshed read={sourcesRead} />
          {notConnected.length === 0 ? (
            <Text size="small" tone="dim">
              {t('productNumbers.gaps.empty')}
            </Text>
          ) : (
            notConnected.map((gap) => (
              <Stack key={gap.source} gap={4} anchor={`gap-${gap.source}`}>
                <Text size="small" weight={600}>
                  {gap.source_name}
                </Text>
                <Text size="small" tone="dim">
                  {gap.closes}
                </Text>
                {gap.providers.length === 0 ? null : (
                  <Button
                    label={t('productNumbers.gaps.connect')}
                    size="small"
                    href={go.to('Connections', {})}
                  />
                )}
              </Stack>
            ))
          )}
        </Stack>
      )}
    </Card>
  );
}

export function AddMarkModal({
  open,
  onClose,
  product,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  product: Product;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { clock, platform } = useEngine();
  useHold('dialog', open);
  const today = dayIn(clock.now().getTime(), platform.device.timeZone);
  const form = useForm('metric.annotation_add', {
    initial: {
      product_id: product.id,
      subject: '',
      kind: 'release',
      starts_on: today,
      ends_on: undefined,
      note: '',
    },
    refresh: ['metric.annotation_list', 'metric.query'],
    onDone: () => {
      onDone(t('productNumbers.mark_added'));
      onClose();
    },
  });

  if (!open) return null;

  return (
    <Modal
      open
      title={t('productNumbers.mark.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="add-mark-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('productNumbers.mark.submit')} kind="ink" anchor="mark-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productNumbers.mark.about')}
        </Text>
        <Field label={t('productNumbers.mark.kind')} error={form.field('kind').error}>
          <Input
            value={String(form.field('kind').value ?? 'release')}
            onChange={(text) => form.field('kind').onChange(text)}
            anchor="mark-kind"
          />
        </Field>
        <Field label={t('productNumbers.mark.starts_on')} error={form.field('starts_on').error}>
          <Input
            value={String(form.field('starts_on').value ?? '')}
            onChange={(text) => form.field('starts_on').onChange(text)}
            placeholder={t('productNumbers.mark.day_placeholder')}
            anchor="mark-starts-on"
          />
        </Field>
        <Field label={t('productNumbers.mark.ends_on')} error={form.field('ends_on').error}>
          <Input
            value={String(form.field('ends_on').value ?? '')}
            onChange={(text) => form.field('ends_on').onChange(text.trim() === '' ? undefined : text.trim())}
            placeholder={t('productNumbers.mark.day_placeholder')}
            anchor="mark-ends-on"
          />
        </Field>
        <Field
          label={t('productNumbers.mark.subject')}
          hint={t('productNumbers.mark.subject_hint')}
          error={form.field('subject').error}
        >
          <Input
            value={String(form.field('subject').value ?? '')}
            onChange={(text) => form.field('subject').onChange(text)}
            anchor="mark-subject"
          />
        </Field>
        <Field label={t('productNumbers.mark.note')} error={form.field('note').error}>
          <Textarea
            value={String(form.field('note').value ?? '')}
            onChange={(text) => form.field('note').onChange(text)}
            rows={3}
            anchor="mark-note"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function PaidCollectModal({
  open,
  onClose,
  product,
  sources,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  product: Product;
  sources: readonly MetricSource[];
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  useHold('dialog', open);
  const paidSources = sources.filter((one) => one.is_paid && one.connection !== null);
  const [queriesText, setQueriesText] = useState('');

  const form = useForm('metric.collect_paid', {
    initial: {
      product_id: product.id,
      connection_id: paidSources[0]?.connection?.id ?? '',
      kind: 'volumes',
      queries: [],
      country: undefined,
      language: undefined,
    },
    refresh: ['metric.runs', 'metric.source_list'],
    onDone: () => {
      onDone(t('productNumbers.collect_paid_started'));
      onClose();
    },
  });

  if (!open) return null;
  const chosenConnId = String(form.field('connection_id').value ?? '');
  const chosenSource =
    paidSources.find((one) => one.connection?.id === chosenConnId) ?? paidSources[0] ?? null;

  return (
    <Modal
      open
      title={t('productNumbers.paid.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="paid-collect-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('productNumbers.collect_paid_action')}
            kind="danger"
            anchor="paid-collect-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productNumbers.paid.about')}
        </Text>
        {chosenSource === null ? null : (
          <Note
            state={chosenSource.estimated_cost_micros !== null ? 'watch' : 'plain'}
            anchor="paid-cost-estimate"
            title={
              chosenSource.estimated_cost_micros !== null
                ? t('productNumbers.paid.estimate', {
                    amount: format.money(chosenSource.estimated_cost_micros),
                  })
                : t('productNumbers.paid.estimate_unknown')
            }
          />
        )}
        {paidSources.length === 0 ? (
          <Note state="watch" title={t('productNumbers.paid.no_connection')} />
        ) : (
          <>
            <Field label={t('productNumbers.paid.connection')} error={form.field('connection_id').error}>
              <Select
                value={String(form.field('connection_id').value ?? '')}
                onChange={(val) => form.field('connection_id').onChange(val)}
                closeLabel={t('answer.close')}
                options={paidSources.map((one) => ({
                  value: one.connection?.id ?? '',
                  label: one.connection?.label ?? one.source_name,
                }))}
                anchor="paid-connection"
              />
            </Field>
            <Field label={t('productNumbers.paid.kind')} error={form.field('kind').error}>
              <Select
                value={String(form.field('kind').value ?? 'volumes')}
                onChange={(val) => form.field('kind').onChange(val as 'volumes' | 'related')}
                closeLabel={t('answer.close')}
                options={[
                  { value: 'volumes', label: t('productNumbers.paid.kind_volumes') },
                  { value: 'related', label: t('productNumbers.paid.kind_related') },
                ]}
                anchor="paid-kind"
              />
            </Field>
            <Field label={t('productNumbers.paid.queries')} error={form.field('queries').error}>
              <Textarea
                value={queriesText}
                onChange={(text) => {
                  setQueriesText(text);
                  form.field('queries').onChange(
                    text
                      .split('\n')
                      .map((line) => line.trim())
                      .filter((line) => line !== ''),
                  );
                }}
                rows={4}
                anchor="paid-queries"
              />
            </Field>
            <Row wrap gap={12}>
              <Field label={t('productNumbers.paid.country')} error={form.field('country').error}>
                <Input
                  value={String(form.field('country').value ?? '')}
                  onChange={(val) => form.field('country').onChange(val.trim() || undefined)}
                  maxLength={2}
                  anchor="paid-country"
                />
              </Field>
              <Field label={t('productNumbers.paid.language')} error={form.field('language').error}>
                <Input
                  value={String(form.field('language').value ?? '')}
                  onChange={(val) => form.field('language').onChange(val.trim() || undefined)}
                  maxLength={5}
                  anchor="paid-language"
                />
              </Field>
            </Row>
          </>
        )}
      </Stack>
    </Modal>
  );
}
