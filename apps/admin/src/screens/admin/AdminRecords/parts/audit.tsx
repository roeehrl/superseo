/** Audit log, feature switch history, and security events (Admin only). */
import { refusalWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Input,
  Link,
  Note,
  Row,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import {
  type AuditList,
  effectWords,
  isUuid,
  outcomeWords,
  type RecordsEffect,
  type RecordsRange,
  rangeBounds,
  rowEffectWords,
  securityKindWords,
} from './records.ts';

const { useReadPages, useGo } = screenHooks('AdminRecords');

function SwitchHistoryCard({ org }: { org: string | null }) {
  const { t, format } = useWords();
  const validOrg = isUuid(org) ? org : undefined;
  const list = useReadPages(
    'switch.history',
    { limit: 20, ...(validOrg === undefined ? {} : { org_id: validOrg }) },
    { events: [] },
  );

  return (
    <Card title={t('adminRecords.switches.title')} level={2} body="flush">
      <ListReading read={list} empty={<Empty icon="sliders">{t('adminRecords.switches.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('adminRecords.switches.title')}
            rows={items}
            keyOf={({ id }) => id}
            minWidth={720}
            columns={[
              {
                key: 'when',
                head: t('adminRecords.switches.when'),
                cell: ({ at }) => (
                  <Text size="small" face="mono">
                    {format.dateTime(at)}
                  </Text>
                ),
              },
              {
                key: 'key',
                head: t('adminRecords.switches.switch'),
                cell: ({ key }) => (
                  <Text size="small" face="mono">
                    {key}
                  </Text>
                ),
              },
              {
                key: 'org',
                head: t('adminRecords.switches.org'),
                cell: ({ org_name }) => (
                  <Text size="small" tone={org_name === null ? 'faint' : 'ink'}>
                    {org_name ?? t('adminRecords.audit.platform')}
                  </Text>
                ),
              },
              {
                key: 'change',
                head: t('adminRecords.switches.change'),
                cell: ({ before, after }) => (
                  <Text size="small" face="mono">
                    {`${t(before ? 'adminRecords.switches.on' : 'adminRecords.switches.off')} → ${t(
                      after ? 'adminRecords.switches.on' : 'adminRecords.switches.off',
                    )}`}
                  </Text>
                ),
              },
              {
                key: 'reason',
                head: t('adminRecords.switches.reason'),
                share: 1.5,
                cell: ({ reason }) => <Text size="small">{reason}</Text>,
              },
              {
                key: 'by',
                head: t('adminRecords.switches.by'),
                cell: ({ by }) => <Text size="small">{by}</Text>,
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}

function SecurityEventsCard({
  range,
  org,
  by,
  isAdmin,
}: {
  range: RecordsRange;
  org: string | null;
  by: string | null;
  isAdmin: boolean;
}) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const bounds = rangeBounds(range, clock.now());
  const validOrg = isUuid(org) ? org : undefined;
  const validBy = isUuid(by) ? by : undefined;
  const list = useReadPages(
    'audit.security_list',
    isAdmin
      ? {
          limit: 25,
          ...bounds,
          ...(validOrg === undefined ? {} : { org_id: validOrg }),
          ...(validBy === undefined ? {} : { identity_id: validBy }),
        }
      : null,
    { events: [] },
  );

  return (
    <Card
      title={t('adminRecords.security.title')}
      note={t('adminRecords.security.sub')}
      level={2}
      body="flush"
      anchor="security-events"
    >
      {!isAdmin ? (
        <Col pad={16}>
          <Note state="plain" title={t('adminRecords.security.needs_admin')} anchor="security-needs-admin" />
        </Col>
      ) : (
        <ListReading read={list} empty={<Empty icon="shield">{t('adminRecords.security.empty')}</Empty>}>
          {(items) => (
            <Table
              label={t('adminRecords.security.title')}
              rows={items}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `row-${id}`}
              minWidth={720}
              columns={[
                {
                  key: 'when',
                  head: t('adminRecords.security.when'),
                  cell: ({ at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(at)}
                    </Text>
                  ),
                },
                {
                  key: 'kind',
                  head: t('adminRecords.security.kind'),
                  cell: ({ kind }) => <Chip state="watch">{t(securityKindWords[kind])}</Chip>,
                },
                {
                  key: 'org',
                  head: t('adminRecords.security.org'),
                  cell: ({ organization }) => (
                    <Text size="small" tone={organization === null ? 'faint' : 'ink'}>
                      {organization?.name ?? organization?.id ?? t('adminRecords.audit.platform')}
                    </Text>
                  ),
                },
                {
                  key: 'person',
                  head: t('adminRecords.security.person'),
                  cell: ({ person }) => <Text size="small">{person?.name ?? ''}</Text>,
                },
                {
                  key: 'record',
                  head: t('adminRecords.security.record'),
                  cell: ({ record }) =>
                    record === null ? null : (
                      <Text size="small" face="mono" tone="dim">
                        {`${record.kind} ${record.id.slice(0, 8)}`}
                      </Text>
                    ),
                },
              ]}
            />
          )}
        </ListReading>
      )}
    </Card>
  );
}

export function AuditPart({
  list,
  range,
  q,
  effect,
  group,
  org,
  by,
  isAdmin,
  onChange,
}: {
  list: ReadPages<AuditList>;
  range: RecordsRange;
  q: string | null;
  effect: RecordsEffect;
  group: string | null;
  org: string | null;
  by: string | null;
  isAdmin: boolean;
  onChange: (next: {
    q?: string | null;
    effect?: RecordsEffect;
    group?: string | null;
    org?: string | null;
    by?: string | null;
  }) => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [orgText, setOrgText] = useState(org ?? '');
  const [byText, setByText] = useState(by ?? '');
  useEffect(() => {
    setOrgText(org ?? '');
  }, [org]);
  useEffect(() => {
    setByText(by ?? '');
  }, [by]);

  const hasFilter =
    q !== null ||
    effect !== 'all' ||
    group !== null ||
    org !== null ||
    by !== null ||
    orgText !== '' ||
    byText !== '';
  const orgError = orgText !== '' && !isUuid(orgText) ? t('adminRecords.filter.bad_uuid') : undefined;
  const byError = byText !== '' && !isUuid(byText) ? t('adminRecords.filter.bad_uuid') : undefined;

  return (
    <Stack gap={16}>
      <Card
        title={t('adminRecords.audit.title')}
        level={2}
        body="flush"
        actions={
          <Segments
            label={t('adminRecords.effect.label')}
            value={effect}
            onChange={(next) => onChange({ effect: next })}
            options={(['all', 'WRITE', 'DANGER'] as const).map((value) => ({
              value,
              label: t(effectWords[value]),
              anchor: `effect-${value}`,
            }))}
          />
        }
      >
        <Stack gap={12} pad={16}>
          <Row wrap gap={12} align="start">
            <Field label={t('adminRecords.filter.search')}>
              <Input
                value={q ?? ''}
                onChange={(value) => onChange({ q: value === '' ? null : value })}
                type="search"
                anchor="filter-q"
              />
            </Field>
            <Field label={t('adminRecords.filter.group')} hint={t('adminRecords.filter.group_hint')}>
              <Input
                value={group ?? ''}
                onChange={(value) => onChange({ group: value === '' ? null : value })}
                mono
                anchor="filter-group"
              />
            </Field>
            <Field label={t('adminRecords.filter.org')} error={orgError}>
              <Input
                value={orgText}
                onChange={(value) => {
                  setOrgText(value);
                  if (value === '') onChange({ org: null });
                  else if (isUuid(value)) onChange({ org: value });
                }}
                mono
                anchor="filter-org"
              />
            </Field>
            <Field label={t('adminRecords.filter.by')} error={byError}>
              <Input
                value={byText}
                onChange={(value) => {
                  setByText(value);
                  if (value === '') onChange({ by: null });
                  else if (isUuid(value)) onChange({ by: value });
                }}
                mono
                anchor="filter-by"
              />
            </Field>
            {hasFilter ? (
              <Button
                label={t('adminRecords.filter.clear')}
                size="small"
                anchor="filter-clear"
                onPress={() => {
                  setOrgText('');
                  setByText('');
                  onChange({ q: null, effect: 'all', group: null, org: null, by: null });
                }}
              />
            ) : null}
          </Row>
        </Stack>
        <ListReading
          read={list}
          empty={
            <Empty icon="list">
              {t(hasFilter ? 'adminRecords.audit.empty_filtered' : 'adminRecords.audit.empty')}
            </Empty>
          }
        >
          {(rows) => (
            <Table
              label={t('adminRecords.audit.title')}
              rows={rows}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `row-${id}`}
              minWidth={980}
              columns={[
                {
                  key: 'when',
                  head: t('adminRecords.audit.when'),
                  share: 1.05,
                  cell: ({ at }) => (
                    <Text size="small" face="mono">
                      {format.dateTime(at)}
                    </Text>
                  ),
                },
                {
                  key: 'who',
                  head: t('adminRecords.audit.who'),
                  share: 1.05,
                  cell: ({ caller }) => (
                    <Col gap={2}>
                      <Text size="small" weight={600}>
                        {caller.name}
                      </Text>
                      {caller.client === null ? null : (
                        <Text size="small" tone="faint">
                          {t('adminRecords.audit.via', { client: caller.client })}
                        </Text>
                      )}
                    </Col>
                  ),
                },
                {
                  key: 'operation',
                  head: t('adminRecords.audit.operation'),
                  share: 1.7,
                  cell: ({ operation }) => (
                    <Text size="small" face="mono">
                      {operation}
                    </Text>
                  ),
                },
                {
                  key: 'effect',
                  head: t('adminRecords.audit.effect'),
                  cell: ({ effect: rowEffect }) =>
                    rowEffect === null ? null : (
                      <Chip state={rowEffect === 'DANGER' ? 'foul' : 'plain'}>
                        {t(rowEffectWords[rowEffect])}
                      </Chip>
                    ),
                },
                {
                  key: 'org',
                  head: t('adminRecords.audit.names'),
                  cell: ({ organization }) =>
                    organization === null ? (
                      <Text size="small" tone="faint">
                        {t('adminRecords.audit.platform')}
                      </Text>
                    ) : (
                      <Link href={go.to('AdminCustomers', { org: organization.id })}>
                        {organization.name ?? organization.id}
                      </Link>
                    ),
                },
                {
                  key: 'what',
                  head: t('adminRecords.audit.what'),
                  share: 1.8,
                  cell: ({ reason, record, refusal }) => (
                    <Col gap={2}>
                      {record === null ? null : <Text size="small">{record.name}</Text>}
                      {reason === null ? null : (
                        <Text size="small" tone="dim">
                          {reason}
                        </Text>
                      )}
                      {refusal === null ? null : (
                        <Text size="small" tone="foul">
                          {t('adminRecords.audit.refused', { reason: refusalWord(locale, refusal.reason) })}
                        </Text>
                      )}
                    </Col>
                  ),
                },
                {
                  key: 'outcome',
                  head: t('adminRecords.audit.outcome'),
                  cell: ({ outcome }) => (
                    <Chip state={outcome === 'ok' ? 'fair' : outcome === 'refused' ? 'foul' : 'plain'}>
                      {t(outcomeWords[outcome])}
                    </Chip>
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Card>
      <SecurityEventsCard range={range} org={org} by={by} isAdmin={isAdmin} />
      <SwitchHistoryCard org={org} />
    </Stack>
  );
}
