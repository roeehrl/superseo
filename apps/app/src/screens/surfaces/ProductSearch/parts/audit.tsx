/** Technical audit, Core Web Vitals field speed, and findings. Chapter 18a section 10.1. */
import { ActButton, ListReading, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Link,
  Note,
  Row,
  Segments,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking } from './shared.tsx';

const { useReadPages, useForm, useGo } = screenHooks('ProductSearch');

type AuditData = DataOf<'main', 'source.audit_get'>;
type Finding = DataOf<'main', 'source.finding_list'>['items'][number];
type FindingFilter = 'open' | 'dismissed' | 'all';

const measureWords = {
  largest_paint: 'productSearch.speed.largest_paint',
  interaction: 'productSearch.speed.interaction',
  layout_shift: 'productSearch.speed.layout_shift',
} as const;

const fixWords = {
  pull_request: 'productSearch.findings.fix_pull_request',
  person: 'productSearch.findings.fix_person',
  listing_edit: 'productSearch.findings.fix_listing_edit',
} as const;

const resultWords = {
  pass: 'productSearch.findings.result_pass',
  fail: 'productSearch.findings.result_fail',
  warn: 'productSearch.findings.result_warn',
  not_applicable: 'productSearch.findings.result_not_applicable',
  could_not_check: 'productSearch.findings.result_could_not_check',
} as const satisfies Record<Finding['result'], string>;

function FindingDialog({
  finding,
  action,
  onClose,
  onDone,
}: {
  finding: Finding;
  action: 'dismiss' | 'reopen';
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('source.finding_update', {
    initial: { finding_id: finding.id, action, reason: '' },
    onDone: () => {
      onDone(t('productSearch.findings.updated'));
      onClose();
    },
  });
  const reason = form.field('reason');
  const title =
    action === 'dismiss'
      ? t('productSearch.findings.dismiss_one', { check: finding.check })
      : t('productSearch.findings.reopen_one', { check: finding.check });

  return (
    <Asking
      title={title}
      about={finding.what}
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productSearch.cancel')} onPress={onClose} anchor="cancel-finding" />
          <ActButton
            form={form}
            label={
              action === 'dismiss'
                ? t('productSearch.findings.dismiss_submit')
                : t('productSearch.findings.reopen_submit')
            }
            kind="ink"
            anchor="submit-finding"
          />
        </>
      }
    >
      <Field label={t('productSearch.findings.reason')} error={reason.error}>
        <Textarea value={reason.value ?? ''} onChange={reason.onChange} rows={3} anchor="finding-reason" />
      </Field>
    </Asking>
  );
}

function SpeedCard({ speed, productKey }: { speed: AuditData['speed']; productKey: string }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Stack gap={8}>
      <Text weight={600}>{t('productSearch.speed.title')}</Text>
      <Text size="small" tone="dim">
        {t('productSearch.speed.note')}
      </Text>
      {speed.length === 0 ? (
        <Text size="small" tone="faint">
          {t('productSearch.speed.empty')}
        </Text>
      ) : (
        <Table
          label={t('productSearch.speed.title')}
          rows={speed}
          keyOf={(item) => `${item.site}-${item.device}-${item.measure}`}
          columns={[
            { key: 'site', head: t('productSearch.speed.site'), cell: (item) => item.site },
            {
              key: 'device',
              head: t('productSearch.speed.device'),
              cell: (item) =>
                item.device === 'phone'
                  ? t('productSearch.speed.device_phone')
                  : t('productSearch.speed.device_desktop'),
            },
            {
              key: 'measure',
              head: t('productSearch.speed.measure'),
              cell: (item) => t(measureWords[item.measure]),
            },
            {
              key: 'value',
              head: t('productSearch.speed.value'),
              numeric: true,
              cell: (item) => {
                if (item.value === null) return t('productSearch.speed.too_few');
                return item.measure === 'layout_shift'
                  ? format.number(item.value, { maximumFractionDigits: 3 })
                  : t('productSearch.speed.ms', { value: format.number(item.value) });
              },
            },
            {
              key: 'threshold',
              head: t('productSearch.speed.threshold'),
              numeric: true,
              cell: (item) =>
                item.measure === 'layout_shift'
                  ? format.number(item.good_up_to, { maximumFractionDigits: 3 })
                  : t('productSearch.speed.ms', { value: format.number(item.good_up_to) }),
            },
            {
              key: 'state',
              head: t('productSearch.findings.result'),
              cell: (item) =>
                item.is_good === null ? (
                  <Chip state="plain">{t('productSearch.speed.too_few')}</Chip>
                ) : item.is_good ? (
                  <Chip state="fair">{t('productSearch.speed.good')}</Chip>
                ) : (
                  <Chip state="foul">{t('productSearch.speed.needs_work')}</Chip>
                ),
            },
            {
              key: 'lineage',
              head: t('productSearch.origin'),
              quiet: true,
              cell: () => (
                <Link href={go.to('NumberLineage', { product: productKey, metric: 'site.speed_field' })}>
                  {t('productSearch.origin')}
                </Link>
              ),
            },
          ]}
        />
      )}
    </Stack>
  );
}

export function AuditSection({
  productId,
  productKey,
  audit,
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  audit: Read<AuditData>;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productSearch.archived.about') : undefined;
  const go = useGo();
  const [filter, setFilter] = useState<FindingFilter>('open');
  const [editing, setEditing] = useState<{ finding: Finding; action: 'dismiss' | 'reopen' } | null>(null);

  const states =
    filter === 'open'
      ? (['open', 'task_queued'] as const)
      : filter === 'dismissed'
        ? (['dismissed'] as const)
        : undefined;
  const findings = useReadPages(
    'source.finding_list',
    {
      product_id: productId,
      engine: 'search',
      ...(states === undefined ? {} : { states: [...states] }),
      limit: 50,
    },
    { events: ['run.*', 'placement.*'] },
  );

  return (
    <Card level={2} title={t('productSearch.audit.title')} anchor="audit">
      <Stack gap={16}>
        <Reading read={audit}>
          {(data) => {
            const current = data.audit;
            return (
              <Stack gap={16}>
                {current === null ? (
                  <Empty icon="search">{t('productSearch.audit.empty')}</Empty>
                ) : (
                  <Stack gap={8}>
                    {current.state === 'running' ? (
                      <Note
                        state="sea"
                        title={t('productSearch.audit.running')}
                        actions={
                          current.run_id === null ? undefined : (
                            <Button
                              label={t('productSearch.open_run')}
                              size="small"
                              href={go.to('RunDetail', { run: current.run_id })}
                            />
                          )
                        }
                      />
                    ) : null}
                    {current.state === 'stopped' ? (
                      <Note
                        state="foul"
                        title={t('productSearch.audit.stopped', {
                          reason: current.stopped_reason ?? '',
                        })}
                        actions={
                          current.run_id === null ? undefined : (
                            <Button
                              label={t('productSearch.open_run')}
                              size="small"
                              href={go.to('RunDetail', { run: current.run_id })}
                            />
                          )
                        }
                      />
                    ) : null}
                    <Row wrap gap={12}>
                      {current.finished_at !== null ? (
                        <Text size="small" tone="dim">
                          {t('productSearch.audit.finished', { at: format.dateTime(current.finished_at) })}
                        </Text>
                      ) : null}
                      {current.pages_read !== null ? (
                        <Text size="small" tone="dim">
                          {t('productSearch.audit.pages_read', { count: current.pages_read })}
                        </Text>
                      ) : null}
                      <Text size="small" tone="dim">
                        {t('productSearch.audit.cost', { cost: format.money(current.cost_micros) })}
                      </Text>
                      {current.run_id !== null ? (
                        <Link href={go.to('RunDetail', { run: current.run_id })}>
                          {t('productSearch.open_run')}
                        </Link>
                      ) : null}
                    </Row>
                    <Text size="small">
                      {t('productSearch.audit.counts', {
                        fail: format.number(current.counts.fail),
                        warn: format.number(current.counts.warn),
                        pass: format.number(current.counts.pass),
                        could_not_check: format.number(current.counts.could_not_check),
                      })}
                    </Text>
                  </Stack>
                )}
                <SpeedCard speed={data.speed} productKey={productKey} />
              </Stack>
            );
          }}
        </Reading>

        <Stack gap={12}>
          <Row wrap justify="spread" gap={8}>
            <Text weight={600}>{t('productSearch.findings.title')}</Text>
            <Segments<FindingFilter>
              label={t('productSearch.findings.title')}
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'open', label: t('productSearch.findings.filter_open') },
                { value: 'dismissed', label: t('productSearch.findings.filter_dismissed') },
                { value: 'all', label: t('productSearch.findings.filter_all') },
              ]}
              anchor="findings-filter"
            />
          </Row>
          <ListReading
            read={findings}
            empty={
              <Empty icon="check">
                {filter === 'open'
                  ? t('productSearch.findings.empty')
                  : t('productSearch.findings.filtered_empty')}
              </Empty>
            }
          >
            {(items) => (
              <Stack gap={8}>
                <Table
                  label={t('productSearch.findings.title')}
                  rows={items}
                  keyOf={(row) => row.id}
                  anchorOf={(row) => `finding-${row.id}`}
                  minWidth={860}
                  columns={[
                    {
                      key: 'check',
                      head: t('productSearch.findings.check'),
                      share: 1.9,
                      cell: (row) => (
                        <Stack gap={2}>
                          <Text weight={600}>{row.check}</Text>
                          {row.address === null ? null : (
                            <Text size="small" face="mono" tone="dim" lines={2}>
                              {row.address.replaceAll('/', '/\u200b')}
                            </Text>
                          )}
                        </Stack>
                      ),
                    },
                    {
                      key: 'what',
                      head: t('productSearch.findings.what'),
                      share: 2.3,
                      cell: (row) => {
                        const passages = findings.outside.filter((o) =>
                          o.source.startsWith(`finding ${row.id},`),
                        );
                        return (
                          <Stack gap={4}>
                            <Text>{row.what}</Text>
                            {passages.map((passage) => (
                              <Outside key={passage.source} text={passage} short />
                            ))}
                          </Stack>
                        );
                      },
                    },
                    {
                      key: 'result',
                      head: t('productSearch.findings.result'),
                      cell: (row) => (
                        <Chip
                          state={
                            row.result === 'fail'
                              ? 'foul'
                              : row.result === 'warn'
                                ? 'watch'
                                : row.result === 'pass'
                                  ? 'fair'
                                  : 'plain'
                          }
                        >
                          {t(resultWords[row.result])}
                        </Chip>
                      ),
                    },
                    {
                      key: 'fix',
                      head: t('productSearch.findings.fix'),
                      cell: (row) => (row.fix === null ? '—' : t(fixWords[row.fix])),
                    },
                    {
                      key: 'actions',
                      head: t('productSearch.actions'),
                      quiet: true,
                      cell: (row) =>
                        row.state === 'dismissed' ? (
                          <Button
                            label={t('productSearch.findings.reopen')}
                            name={t('productSearch.findings.reopen_one', { check: row.check })}
                            size="small"
                            disabled={isArchived}
                            reason={archivedReason}
                            onPress={() => setEditing({ finding: row, action: 'reopen' })}
                            anchor={`finding-reopen-${row.id}`}
                          />
                        ) : (
                          <Button
                            label={t('productSearch.findings.dismiss')}
                            name={t('productSearch.findings.dismiss_one', { check: row.check })}
                            size="small"
                            disabled={isArchived}
                            reason={archivedReason}
                            onPress={() => setEditing({ finding: row, action: 'dismiss' })}
                            anchor={`finding-dismiss-${row.id}`}
                          />
                        ),
                    },
                  ]}
                />
                {findings.hasMore ? (
                  <Button
                    label={t('productSearch.show_more')}
                    onPress={findings.more}
                    anchor="findings-more"
                  />
                ) : null}
              </Stack>
            )}
          </ListReading>
        </Stack>
      </Stack>

      {editing === null ? null : (
        <FindingDialog
          finding={editing.finding}
          action={editing.action}
          onClose={() => setEditing(null)}
          onDone={onDone}
        />
      )}
    </Card>
  );
}
