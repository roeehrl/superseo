/** Pause history table and do-not-contact list with filters, aside, and lift trigger. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Empty,
  Grow,
  HBar,
  Input,
  Link,
  MainAside,
  Row,
  SectionHead,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import {
  type MailboxPause,
  type SuppressionItem,
  suppressionSourceTone,
  suppressionSourceWords,
} from './shared.ts';

const { useGo } = screenHooks('Mailboxes');

export function PausesTable({ pauses, address }: { pauses: readonly MailboxPause[]; address?: string }) {
  const { t, format } = useWords();
  const columns: readonly Column<MailboxPause>[] = [
    {
      key: 'when',
      head: t('mailboxes.pauses.col.when'),
      share: 1.2,
      cell: (row) => format.dateTime(row.at),
    },
    {
      key: 'kind',
      head: t('mailboxes.pauses.col.kind'),
      share: 1,
      text: (row) => (row.by_itself ? t('mailboxes.pauses.self') : t('mailboxes.pauses.person')),
      cell: (row) => (
        <Chip state={row.by_itself ? 'watch' : 'plain'}>
          {row.by_itself ? t('mailboxes.pauses.self') : t('mailboxes.pauses.person')}
        </Chip>
      ),
    },
    {
      key: 'why',
      head: t('mailboxes.pauses.col.why'),
      share: 2.2,
      cell: (row) => (
        <Stack gap={2}>
          <Text size="small">{row.why}</Text>
          <Text size="tiny" tone="faint">
            {t('mailboxes.pauses.cap_before', { cap: format.number(row.cap_before) })}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'held',
      head: t('mailboxes.pauses.col.held'),
      share: 1,
      cell: (row) => t('mailboxes.pauses.held_people', { count: row.people_held }),
    },
    {
      key: 'ended',
      head: t('mailboxes.pauses.col.ended'),
      share: 1.8,
      text: (row) =>
        row.resumed
          ? t('mailboxes.pauses.resumed_at', {
              at: format.dateTime(row.resumed.at),
              cap: format.number(row.resumed.cap_after),
            })
          : t('mailboxes.pauses.still_paused'),
      cell: (row) =>
        row.resumed ? (
          <Stack gap={2}>
            <Text size="small">
              {t('mailboxes.pauses.resumed_at', {
                at: format.dateTime(row.resumed.at),
                cap: format.number(row.resumed.cap_after),
              })}
            </Text>
            {row.resumed.by ? (
              <Text size="tiny" tone="faint">
                {t('mailboxes.pauses.resumed_by', { actor: row.resumed.by.name })}
              </Text>
            ) : null}
          </Stack>
        ) : (
          <Chip state="watch">{t('mailboxes.pauses.still_paused')}</Chip>
        ),
    },
  ];

  return (
    <Card
      title={
        address === undefined ? t('mailboxes.pauses.title') : t('mailboxes.pauses.title_for', { address })
      }
      body="flush"
      footer={
        <Text size="tiny" tone="faint">
          {t('mailboxes.pauses.footer')}
        </Text>
      }
    >
      <Table
        label={t('mailboxes.pauses.label')}
        columns={columns}
        rows={pauses}
        keyOf={(row) => `${row.at}-${row.cap_before}`}
        anchorOf={(row) => `pause-${row.at.replace(/[^a-zA-Z0-9]/g, '-')}`}
        empty={<Empty icon="history">{t('mailboxes.pauses.empty')}</Empty>}
        minWidth={760}
      />
    </Card>
  );
}

export function DoNotContactSection({
  suppressions,
  listFilter,
  onListFilter,
  search,
  onSearch,
  onAdd,
  onImport,
  onLift,
}: {
  suppressions: ReadPages<DataOf<'main', 'suppression.list'>>;
  listFilter: 'all' | 'addresses' | 'domains';
  onListFilter: (next: 'all' | 'addresses' | 'domains') => void;
  search: string;
  onSearch: (next: string) => void;
  onAdd: () => void;
  onImport: () => void;
  onLift: (entry: SuppressionItem) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const addWhyNot = useWhyNot('suppression.add');
  const importWhyNot = useWhyNot('suppression.import');
  const removeWhyNot = useWhyNot('suppression.remove');

  const counts = suppressions.beside?.counts ?? null;
  const maxSource =
    counts === null
      ? 1
      : Math.max(
          1,
          counts.by_source.person,
          counts.by_source.hard_bounce,
          counts.by_source.reply,
          counts.by_source.opt_out_link,
          counts.by_source.complaint,
          counts.by_source.address_changed,
        );

  const columns: readonly Column<SuppressionItem>[] = [
    {
      key: 'value',
      head: t('mailboxes.dnc.col.value'),
      share: 2.0,
      text: (row) => row.value,
      cell: (row) => (
        <Stack gap={2}>
          <Text size="small" face="mono" weight={600}>
            {row.value}
          </Text>
          <Text size="tiny" tone="faint">
            {t(row.kind === 'address' ? 'mailboxes.dnc.kind.address' : 'mailboxes.dnc.kind.domain')}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'source',
      head: t('mailboxes.dnc.col.source'),
      share: 2.1,
      text: (row) => t(suppressionSourceWords[row.source]),
      cell: (row) => (
        <Stack gap={2} align="start">
          <Chip state={suppressionSourceTone[row.source]}>{t(suppressionSourceWords[row.source])}</Chip>
          {row.maybe_automatic ? (
            <Text size="tiny" tone="faint">
              {t('mailboxes.dnc.maybe_automatic')}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'reason',
      head: t('mailboxes.dnc.col.reason'),
      share: 1.9,
      cell: (row) => (
        <Stack gap={2}>
          {row.reason ? <Text size="small">{row.reason}</Text> : null}
          {row.from_sequence ? (
            <Link href={go.to('SequenceDetail', { sequence: row.from_sequence.id })}>
              <Text size="tiny" tone="faint">
                {t('mailboxes.dnc.from_sequence', {
                  name: row.from_sequence.name,
                  step: format.number(row.from_sequence.step),
                })}
              </Text>
            </Link>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'added',
      head: t('mailboxes.dnc.col.added'),
      share: 1.1,
      text: (row) => format.day(row.added.at),
      cell: (row) => (
        <Stack gap={2}>
          <Text size="small">{format.day(row.added.at)}</Text>
          {row.added.by ? (
            <Text size="tiny" tone="faint">
              {row.added.by.name}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'actions',
      head: t('mailboxes.dnc.col.actions'),
      quiet: true,
      share: 0.7,
      text: (_row) => t('mailboxes.lift'),
      cell: (row) => (
        <Button
          label={t('mailboxes.lift')}
          name={t('mailboxes.lift_one', { value: row.value })}
          size="small"
          kind="ghost"
          disabled={removeWhyNot !== null}
          reason={removeWhyNot ?? undefined}
          call={{ operation: 'suppression.remove', input: { suppression_id: row.id } }}
          onPress={() => onLift(row)}
          anchor={`lift-${row.id}`}
        />
      ),
    },
  ];

  const hasFilter = listFilter !== 'all' || search.trim() !== '';

  return (
    <Stack gap={16}>
      <SectionHead
        title={
          counts === null
            ? t('mailboxes.dnc.title')
            : `${t('mailboxes.dnc.title')} (${format.number(counts.all)})`
        }
      />
      <MainAside
        width="normal"
        aside={
          <Stack gap={16}>
            <Card title={t('mailboxes.unsub.title')} note={t('mailboxes.unsub.note')}>
              <Stack gap={12}>
                <Stack gap={2}>
                  <Text size="small" weight={600}>
                    {t('mailboxes.unsub.1.title')}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {t('mailboxes.unsub.1.body')}
                  </Text>
                </Stack>
                <Stack gap={2}>
                  <Text size="small" weight={600}>
                    {t('mailboxes.unsub.2.title')}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {t('mailboxes.unsub.2.body')}
                  </Text>
                </Stack>
                <Stack gap={2}>
                  <Text size="small" weight={600}>
                    {t('mailboxes.unsub.3.title')}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {t('mailboxes.unsub.3.body')}
                  </Text>
                </Stack>
                <Stack gap={2}>
                  <Text size="small" weight={600}>
                    {t('mailboxes.unsub.4.title')}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {t('mailboxes.unsub.4.body')}
                  </Text>
                </Stack>
              </Stack>
            </Card>

            {counts ? (
              <Card
                title={t('mailboxes.counts.title')}
                note={t('mailboxes.counts.note', {
                  addresses: format.number(counts.addresses),
                  domains: format.number(counts.domains),
                })}
                footer={
                  <Row wrap gap={8}>
                    <Text size="tiny" tone="faint">
                      {t('mailboxes.counts.written_to', {
                        count: counts.written_to,
                        total: format.number(counts.all),
                      })}
                    </Text>
                    <Grow />
                    <Button
                      label={t('mailboxes.open_leads')}
                      size="small"
                      kind="ghost"
                      href={go.to('Leads', {})}
                    />
                  </Row>
                }
              >
                <Stack gap={4}>
                  <HBar
                    label={t('mailboxes.dnc.source.person')}
                    share={counts.by_source.person / maxSource}
                    value={format.number(counts.by_source.person)}
                  />
                  <HBar
                    label={t('mailboxes.dnc.source.hard_bounce')}
                    share={counts.by_source.hard_bounce / maxSource}
                    value={format.number(counts.by_source.hard_bounce)}
                    state="foul"
                  />
                  <HBar
                    label={t('mailboxes.dnc.source.reply')}
                    share={counts.by_source.reply / maxSource}
                    value={format.number(counts.by_source.reply)}
                  />
                  <HBar
                    label={t('mailboxes.dnc.source.opt_out_link')}
                    share={counts.by_source.opt_out_link / maxSource}
                    value={format.number(counts.by_source.opt_out_link)}
                  />
                  <HBar
                    label={t('mailboxes.dnc.source.complaint')}
                    share={counts.by_source.complaint / maxSource}
                    value={format.number(counts.by_source.complaint)}
                    state="watch"
                  />
                  <HBar
                    label={t('mailboxes.dnc.source.address_changed')}
                    share={counts.by_source.address_changed / maxSource}
                    value={format.number(counts.by_source.address_changed)}
                    state="watch"
                  />
                </Stack>
              </Card>
            ) : null}
          </Stack>
        }
      >
        <Card
          label={t('mailboxes.dnc.title')}
          body="flush"
          footer={
            <Text size="tiny" tone="faint">
              {t('mailboxes.dnc.footer')}
            </Text>
          }
        >
          <Stack gap={12}>
            <Row wrap gap={8}>
              <Segments<'all' | 'addresses' | 'domains'>
                label={t('mailboxes.dnc.label')}
                value={listFilter}
                onChange={onListFilter}
                options={[
                  {
                    value: 'all',
                    label: t('mailboxes.dnc.filter.all'),
                    ...(counts === null ? {} : { count: format.number(counts.all) }),
                  },
                  {
                    value: 'addresses',
                    label: t('mailboxes.dnc.filter.addresses'),
                    ...(counts === null ? {} : { count: format.number(counts.addresses) }),
                  },
                  {
                    value: 'domains',
                    label: t('mailboxes.dnc.filter.domains'),
                    ...(counts === null ? {} : { count: format.number(counts.domains) }),
                  },
                ]}
                anchor="dnc-filter"
              />
              <Grow />
              <Input
                label={t('mailboxes.dnc.search_label')}
                value={search}
                onChange={onSearch}
                placeholder={t('mailboxes.dnc.search_placeholder')}
                anchor="dnc-search"
              />
              <Button
                label={t('mailboxes.import_entries')}
                size="small"
                disabled={importWhyNot !== null}
                reason={importWhyNot ?? undefined}
                call={{ operation: 'suppression.import', input: { entries: [] } }}
                onPress={onImport}
                anchor="dnc-import"
              />
              <Button
                label={t('mailboxes.add_entry')}
                kind="ink"
                size="small"
                icon="plus"
                disabled={addWhyNot !== null}
                reason={addWhyNot ?? undefined}
                call={{ operation: 'suppression.add', input: { kind: 'address', value: '' } }}
                onPress={onAdd}
                anchor="dnc-add"
              />
            </Row>
            <ListReading
              read={suppressions}
              empty={
                <Empty icon="shield">
                  {t(hasFilter ? 'mailboxes.dnc.empty_filtered' : 'mailboxes.dnc.empty')}
                </Empty>
              }
            >
              {(rows) => (
                <Table
                  label={t('mailboxes.dnc.label')}
                  columns={columns}
                  rows={rows}
                  keyOf={(row) => row.id}
                  anchorOf={(row) => `entry-${row.id}`}
                  minWidth={780}
                />
              )}
            </ListReading>
          </Stack>
        </Card>
      </MainAside>
    </Stack>
  );
}
