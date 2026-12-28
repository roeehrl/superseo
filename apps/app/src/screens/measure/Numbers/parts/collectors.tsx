/** Collectors table, source toggles, free collection, and paid keyword collection (DANGER confirm). */
import { routeWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  Modal,
  Note,
  RouteChip,
  Row,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { collectorNeedsKeys, collectorStateKeys, type MetricSource, runStateKeys } from './format.ts';

const { useAct, useGo, useForm } = screenHooks('Numbers');

const standingChipState = {
  healthy: 'fair',
  late: 'watch',
  at_risk: 'foul',
  waits: 'magenta',
  off: 'plain',
} as const;

export function PaidCollectModal({
  open,
  onClose,
  products,
  sources,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  products: readonly Product[];
  sources: readonly MetricSource[];
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  useHold('dialog', open);
  const paidSources = sources.filter((one) => one.is_paid && one.connection !== null);
  const [queriesText, setQueriesText] = useState('');
  const defaultProduct = products[0]?.id ?? '';
  const defaultConn = paidSources[0]?.connection?.id ?? '';
  const [selectedConnId, setSelectedConnId] = useState(defaultConn);
  const selectedSource =
    paidSources.find((one) => one.connection?.id === selectedConnId) ?? paidSources[0] ?? null;

  const form = useForm('metric.collect_paid', {
    initial: {
      product_id: defaultProduct,
      connection_id: defaultConn,
      kind: 'volumes',
      queries: [],
      country: undefined,
      language: undefined,
    },
    refresh: ['metric.runs', 'metric.source_list'],
    onDone: () => {
      onDone(t('numbers.collect_paid_started'));
      onClose();
    },
  });

  if (!open) return null;

  return (
    <Modal
      open
      title={t('numbers.paid.title')}
      closeLabel={t('answer.close')}
      onClose={onClose}
      anchor="paid-collect-modal"
      footer={
        <>
          <Button label={t('answer.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('numbers.collect_paid_action')}
            kind="danger"
            anchor="paid-collect-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('numbers.paid.about')}
        </Text>
        {selectedSource !== null ? (
          <Note
            state="watch"
            title={
              selectedSource.estimated_cost_micros !== null
                ? t('numbers.paid.estimated_cost', {
                    cost: format.money(selectedSource.estimated_cost_micros),
                  })
                : t('numbers.paid.estimated_cost_unknown')
            }
            anchor="paid-cost-estimate"
          />
        ) : null}
        {paidSources.length === 0 ? (
          <Note state="watch" title={t('numbers.paid.no_connection')} anchor="paid-no-connection" />
        ) : (
          <>
            <Field label={t('numbers.paid.product')} error={form.field('product_id').error}>
              <Select
                value={String(form.field('product_id').value ?? '')}
                onChange={(val) => form.field('product_id').onChange(val)}
                closeLabel={t('answer.close')}
                options={products.map((one) => ({ value: one.id, label: one.name }))}
                anchor="paid-product"
              />
            </Field>
            <Field label={t('numbers.paid.connection')} error={form.field('connection_id').error}>
              <Select
                value={String(form.field('connection_id').value ?? '')}
                onChange={(val) => {
                  setSelectedConnId(val);
                  form.field('connection_id').onChange(val);
                }}
                closeLabel={t('answer.close')}
                options={paidSources.map((one) => ({
                  value: one.connection?.id ?? '',
                  label: one.connection?.label ?? one.source_name,
                }))}
                anchor="paid-connection"
              />
            </Field>
            <Field label={t('numbers.paid.kind')} error={form.field('kind').error}>
              <Select
                value={String(form.field('kind').value ?? 'volumes')}
                onChange={(val) => form.field('kind').onChange(val as 'volumes' | 'related')}
                closeLabel={t('answer.close')}
                options={[
                  { value: 'volumes', label: t('numbers.paid.kind_volumes') },
                  { value: 'related', label: t('numbers.paid.kind_related') },
                ]}
                anchor="paid-kind"
              />
            </Field>
            <Field
              label={t('numbers.paid.queries')}
              hint={t('numbers.paid.queries_hint')}
              error={form.field('queries').error}
            >
              <Textarea
                value={queriesText}
                onChange={(text) => {
                  setQueriesText(text);
                  const list = text
                    .split('\n')
                    .map((line) => line.trim())
                    .filter((line) => line !== '');
                  form.field('queries').onChange(list);
                }}
                rows={4}
                anchor="paid-queries"
              />
            </Field>
            <Row wrap gap={12}>
              <Field label={t('numbers.paid.country')} error={form.field('country').error}>
                <Input
                  value={String(form.field('country').value ?? '')}
                  onChange={(val) => form.field('country').onChange(val.trim() || undefined)}
                  maxLength={2}
                  anchor="paid-country"
                />
              </Field>
              <Field label={t('numbers.paid.language')} error={form.field('language').error}>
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

export function CollectorsCard({
  sourcesRead,
  products,
  onOpenPaid,
  onDone,
}: {
  sourcesRead: ReadPages<DataOf<'main', 'metric.source_list'>>;
  products: readonly Product[];
  onOpenPaid: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const productById = new Map(products.map((product) => [product.id, product]));
  const collect = useAct('metric.collect', {
    refresh: ['metric.source_list', 'metric.runs', 'metric.query'],
    onDone: () => onDone(t('numbers.collect_started')),
  });
  const toggle = useAct('metric.source_set', {
    refresh: ['metric.source_list', 'metric.query'],
    onDone: (data) =>
      onDone(data.is_on ? t('numbers.collectors.turned_on') : t('numbers.collectors.turned_off')),
  });

  const counts = sourcesRead.beside?.counts;

  return (
    <Card
      title={t('numbers.collectors.title')}
      level={2}
      body="flush"
      anchor="collectors"
      actions={
        <Row wrap gap={8}>
          {counts === undefined ? null : (
            <>
              <Chip state="fair">{t('numbers.collectors.healthy', { count: counts.healthy })}</Chip>
              {counts.waits > 0 ? (
                <Chip state="magenta">{t('numbers.collectors.waits', { count: counts.waits })}</Chip>
              ) : null}
              {counts.at_risk > 0 ? (
                <Chip state="foul">{t('numbers.collectors.at_risk', { count: counts.at_risk })}</Chip>
              ) : null}
              {counts.not_connected > 0 ? (
                <Chip state="plain">
                  {t('numbers.collectors.not_connected', { count: counts.not_connected })}
                </Chip>
              ) : null}
            </>
          )}
          <Button
            label={t('numbers.collect_paid')}
            size="small"
            onPress={onOpenPaid}
            anchor="open-paid-collect"
          />
          <Button
            label={t('numbers.open_connections')}
            size="small"
            kind="ghost"
            iconEnd="right"
            href={go.to('Connections', {})}
            anchor="collectors-connections"
          />
        </Row>
      }
      footer={
        <Text size="small" tone="dim">
          {t('numbers.collectors.footer')}
        </Text>
      }
    >
      <Stack gap={8}>
        <ActAnswer act={collect} label={t('numbers.collect_free')} />
        <ActAnswer act={toggle} label={t('numbers.collectors.title')} />
        <ListReading
          read={sourcesRead}
          empty={
            <Empty
              icon="plug"
              action={<Button label={t('numbers.open_connections')} href={go.to('Connections', {})} />}
            >
              {t('numbers.collectors.empty')}
            </Empty>
          }
        >
          {(items) => {
            const countsBySource = new Map<string, number>();
            for (const item of items) {
              countsBySource.set(item.source, (countsBySource.get(item.source) ?? 0) + 1);
            }
            return (
              <Table
                label={t('numbers.collectors.title')}
                rows={items}
                keyOf={({ id }) => id}
                anchorOf={({ id }) => `collector-${id}`}
                minWidth={760}
                columns={[
                  {
                    key: 'source',
                    head: t('numbers.collectors.col_source'),
                    share: 2.0,
                    cell: (one) => {
                      const product = productById.get(one.product_id);
                      const shared = (countsBySource.get(one.source) ?? 1) > 1;
                      return (
                        <Stack gap={2}>
                          <Row wrap gap={6}>
                            <Text weight={600}>{one.source_name}</Text>
                            {product !== undefined && (products.length > 1 || shared) ? (
                              <Chip state="plain">{product.name}</Chip>
                            ) : null}
                          </Row>
                          <Text size="tiny" tone="faint">
                            {one.what}
                          </Text>
                        </Stack>
                      );
                    },
                  },
                  {
                    key: 'keeps',
                    head: t('numbers.collectors.col_keeps'),
                    share: 1.2,
                    cell: (one) => (
                      <Stack gap={2}>
                        <Text size="small" tone={one.standing === 'at_risk' ? 'foul' : 'ink'}>
                          {one.source_keeps ?? t('numbers.collectors.keeps_forever')}
                        </Text>
                        {one.days_lost_from === null ? null : (
                          <Text size="tiny" tone="foul">
                            {t('numbers.collectors.lost_from', {
                              day: format.day(one.days_lost_from),
                            })}
                          </Text>
                        )}
                      </Stack>
                    ),
                  },
                  {
                    key: 'route',
                    head: t('numbers.collectors.col_route'),
                    share: 1.0,
                    cell: (one) => (
                      <Stack gap={2}>
                        <RouteChip route={one.route}>
                          {one.route === 'api' ||
                          one.route === 'browser' ||
                          one.route === 'by_hand' ||
                          one.route === 'pull_request'
                            ? routeWord(locale, one.route)
                            : one.route}
                        </RouteChip>
                        <Text size="tiny" tone="faint">
                          {one.schedule_text}
                        </Text>
                      </Stack>
                    ),
                  },
                  {
                    key: 'last',
                    head: t('numbers.collectors.col_last'),
                    share: 1.0,
                    cell: (one) => (
                      <Stack gap={2}>
                        <Text size="small" face="mono">
                          {one.last_run === null
                            ? t('numbers.collectors.never')
                            : format.dateTime(one.last_run.created_at)}
                        </Text>
                        {one.last_run === null ? null : (
                          <Text size="tiny" tone="faint">
                            {t(runStateKeys[one.last_run.state])}
                          </Text>
                        )}
                      </Stack>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('numbers.collectors.col_state'),
                    share: 1.0,
                    cell: (one) => (
                      <Stack gap={4}>
                        <Chip state={standingChipState[one.standing]}>
                          {t(collectorStateKeys[one.standing])}
                        </Chip>
                        {one.handoff_session_id !== null ? (
                          <Button
                            label={t('numbers.collectors.open_session')}
                            size="small"
                            kind="ghost"
                            href={go.to('BrowserSession', { session: one.handoff_session_id })}
                            anchor={`collector-session-${one.id}`}
                          />
                        ) : one.needs === null ? null : (
                          <Button
                            label={t(collectorNeedsKeys[one.needs])}
                            size="small"
                            kind="ghost"
                            href={go.to('Connections', {})}
                          />
                        )}
                      </Stack>
                    ),
                  },
                  {
                    key: 'actions',
                    head: t('numbers.collectors.col_actions'),
                    quiet: true,
                    share: 1.35,
                    cell: (one) => (
                      <Row wrap gap={4}>
                        {one.is_paid ? (
                          <Button
                            label={t('numbers.collect_paid_action')}
                            size="small"
                            onPress={onOpenPaid}
                            anchor={`paid-${one.id}`}
                          />
                        ) : (
                          <ActButton
                            act={collect}
                            input={{ metric_source_id: one.id }}
                            label={t('numbers.collectors.collect_short')}
                            name={t('numbers.collectors.collect_one', { source: one.source_name })}
                            size="small"
                            elsewhere
                            anchor={`collect-${one.id}`}
                          />
                        )}
                        <ActButton
                          act={toggle}
                          input={{ metric_source_id: one.id, is_on: !one.is_on }}
                          label={
                            one.is_on
                              ? t('numbers.collectors.turn_off_short')
                              : t('numbers.collectors.turn_on_short')
                          }
                          name={
                            one.is_on
                              ? t('numbers.collectors.turn_off', { source: one.source_name })
                              : t('numbers.collectors.turn_on', { source: one.source_name })
                          }
                          size="small"
                          kind="ghost"
                          elsewhere
                          anchor={`toggle-${one.id}`}
                        />
                      </Row>
                    ),
                  },
                ]}
              />
            );
          }}
        </ListReading>
      </Stack>
    </Card>
  );
}
