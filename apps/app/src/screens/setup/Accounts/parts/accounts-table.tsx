/** KPI summary strip, accounts table, and add-account modal. Chapter 18b section 3.2. */
import { stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Col,
  type Column,
  Empty,
  Field,
  Input,
  Kpis,
  Modal,
  Row,
  Select,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type Account,
  accountRefresh,
  codeSourceWords,
  type RunnerRow,
  runsOnOptions,
  runsOnWords,
  standingColor,
} from './shared.ts';

const { useForm, useGo, useReadPages } = screenHooks('Accounts');

export function AccountFigures({
  accounts,
  waitingCount,
  runners,
  codesEntered,
  loading = false,
}: {
  accounts: readonly Account[];
  waitingCount: number;
  runners: readonly RunnerRow[];
  codesEntered: number | null;
  loading?: boolean;
}) {
  const { t, format } = useWords();
  const online = runners.filter(({ health }) => health === 'online').length;
  const dash = '—';
  return (
    <Kpis
      items={[
        {
          key: 'accounts',
          label: t('accounts.kpi.accounts'),
          value: loading ? dash : format.number(accounts.length),
          source: t('accounts.kpi.accounts_about'),
        },
        {
          key: 'sessions',
          label: t('accounts.kpi.sessions'),
          value: loading ? dash : format.number(waitingCount),
          source:
            !loading && waitingCount === 0 ? t('accounts.kpi.sessions_none') : t('accounts.section.browser'),
        },
        {
          key: 'codes',
          label: t('accounts.kpi.codes'),
          value: codesEntered === null ? dash : format.number(codesEntered),
          source: t('accounts.kpi.codes_about'),
        },
        {
          key: 'runners',
          label: t('accounts.kpi.runners'),
          value: loading ? dash : format.number(online),
          unit: loading ? undefined : `/ ${format.number(runners.length)}`,
          source: t('accounts.kpi.runners_about'),
        },
      ]}
    />
  );
}

export function AccountsTable({ accounts, onAdd }: { accounts: readonly Account[]; onAdd: () => void }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const columns: readonly Column<Account>[] = [
    {
      key: 'account',
      head: t('accounts.accounts.col.account'),
      share: 1.55,
      text: (one) => `${one.place.name} ${one.handle}`,
      cell: (one) => (
        <Col gap={2}>
          <Text weight={600} lines={1}>
            {one.handle}
          </Text>
          <Text size="tiny" tone="faint">
            {[
              one.place.name,
              one.label === '' ? null : one.label,
              one.is_brand_account ? t('accounts.accounts.brand') : null,
            ]
              .filter((part): part is string => part !== null)
              .join(' · ')}
          </Text>
          {one.posts_as_you.length === 0 ? null : (
            <Text size="tiny" tone="ink">
              {t('accounts.accounts.posts_as_you', {
                places: format.list(one.posts_as_you.map(({ name }) => name)),
              })}
            </Text>
          )}
        </Col>
      ),
    },
    {
      key: 'owner',
      head: t('accounts.accounts.col.owner'),
      share: 0.85,
      cell: (one) => (
        <Text size="small" tone={one.owner === null ? 'faint' : 'ink'}>
          {one.owner?.name ?? t('accounts.accounts.owner_org')}
        </Text>
      ),
    },
    {
      key: 'standing',
      head: t('accounts.accounts.col.standing'),
      share: 1.15,
      cell: (one) => (
        <Col gap={4} align="start">
          <Row wrap gap={4}>
            <Chip state={standingColor[one.standing]}>{stateWord(locale, 'accounts', one.standing)}</Chip>
            {one.paused === null ? null : <Chip state="plain">{t('accounts.accounts.paused')}</Chip>}
          </Row>
          <Text size="tiny" tone="faint">
            {one.age_days === null
              ? t('accounts.accounts.age_unknown')
              : t('accounts.accounts.age_days', { count: one.age_days })}
          </Text>
          {one.standing === 'unknown' ? (
            <Text size="tiny" tone="faint">
              {t('accounts.accounts.standing_unknown_note')}
            </Text>
          ) : null}
          {one.karma === null ? null : (
            <Text size="tiny" tone="faint">
              {t('accounts.accounts.karma', { count: one.karma })}
            </Text>
          )}
          {one.stopped === null ? null : (
            <Text size="tiny" tone="foul">
              {t(
                one.stopped.why === 'removal'
                  ? 'accounts.accounts.stopped_removal'
                  : 'accounts.accounts.stopped_warning',
              )}
            </Text>
          )}
        </Col>
      ),
    },
    {
      key: 'promo',
      head: t('accounts.accounts.col.promo'),
      share: 1.28,
      cell: (one) => (
        <Col gap={2}>
          <Text size="small" tone={one.promotional_limit.is_over ? 'foul' : 'ink'}>
            {one.promotional_share === null
              ? t('accounts.accounts.promo_unknown')
              : t('accounts.accounts.promo_share', {
                  share: format.percent(one.promotional_share),
                  limit: format.percent(one.promotional_limit.percent / 100),
                })}
          </Text>
          {one.promotional_limit.is_over ? (
            <Text size="tiny" tone="foul">
              {t('accounts.accounts.promo_over')}
            </Text>
          ) : null}
        </Col>
      ),
    },
    {
      key: 'pacing',
      head: t('accounts.accounts.col.pacing'),
      share: 1.0,
      cell: (one) => (
        <Col gap={2}>
          <Text size="small">
            {t('accounts.accounts.pacing_day', {
              remaining: format.number(one.pacing.day.left),
              most: format.number(one.pacing.day.most),
            })}
          </Text>
          <Text size="tiny" tone="faint">
            {t('accounts.accounts.pacing_week', {
              remaining: format.number(one.pacing.week.left),
              most: format.number(one.pacing.week.most),
            })}
          </Text>
          {one.pacing.is_halved ? (
            <Text size="tiny" tone="dim">
              {t('accounts.accounts.pacing_halved')}
            </Text>
          ) : null}
        </Col>
      ),
    },
    {
      key: 'sign_ins',
      head: t('accounts.accounts.col.sign_ins'),
      share: 1.25,
      cell: (one) => {
        const offlineRunner = one.sign_ins.find(
          (s) => s.runner !== null && s.runner.offline_since !== null,
        )?.runner;
        const offlineCloud = one.sign_ins.find(
          (sign) => sign.place === 'cloud' && offlineRunner !== undefined,
        );
        const lapse = one.sign_ins.flatMap(({ sign_in_ends_at }) => sign_in_ends_at ?? []).sort()[0];
        return (
          <Col gap={2}>
            <Text size="small">{t(runsOnWords[one.runs_on])}</Text>
            {one.sign_ins.length === 0 ? (
              <Text size="tiny" tone="faint">
                {t('accounts.accounts.no_sign_in')}
              </Text>
            ) : (
              <Text size="tiny" tone="faint">
                {format.list(
                  one.sign_ins.map((sign) =>
                    sign.place === 'runner'
                      ? (sign.runner?.label ?? t('accounts.place.runner'))
                      : t('accounts.place.cloud'),
                  ),
                )}
              </Text>
            )}
            {offlineCloud !== undefined &&
            offlineRunner?.offline_since != null &&
            one.runs_on !== 'runner_only' ? (
              <Text size="tiny" tone="watch">
                {t('accounts.accounts.runner_offline_cloud', {
                  at: format.dateTime(offlineRunner.offline_since),
                })}
              </Text>
            ) : offlineRunner?.offline_since != null && one.runs_on === 'runner_only' ? (
              <Text size="tiny" tone="watch">
                {t('accounts.accounts.waiting_runner')}
              </Text>
            ) : null}
            {lapse === undefined ? null : (
              <Text size="tiny" tone="dim">
                {t('accounts.accounts.lapses', { day: format.day(lapse) })}
              </Text>
            )}
          </Col>
        );
      },
    },
    {
      key: 'codes',
      head: t('accounts.accounts.col.codes'),
      share: 1.18,
      cell: (one) => <Text size="small">{t(codeSourceWords[one.code_source])}</Text>,
    },
    {
      key: 'open',
      head: t('accounts.accounts.col.open'),
      quiet: true,
      share: 1.08,
      cell: (one) => (
        <Button
          label={t('accounts.accounts.manage')}
          name={t('accounts.accounts.manage_one', { name: one.handle })}
          size="small"
          href={go.to('Accounts', { account: one.id })}
        />
      ),
    },
  ];
  return (
    <Card body="flush" label={t('accounts.section.accounts')}>
      <Table
        label={t('accounts.section.accounts')}
        columns={columns}
        rows={accounts}
        keyOf={({ id }) => id}
        anchorOf={({ id }) => `account-${id}`}
        minWidth={860}
        empty={
          <Empty
            icon="user"
            action={<Button label={t('accounts.add_account')} size="small" icon="plus" onPress={onAdd} />}
          >
            {t('accounts.accounts.empty')}
          </Empty>
        }
      />
    </Card>
  );
}

export function AddAccountModal({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const [search, setSearch] = useState('');
  const venues = useReadPages('venue.list', { limit: 200 }, { events: [] });
  useEveryPage(venues);
  const form = useForm('account.add', {
    initial: {
      venue_id: '',
      handle: '',
      label: '',
      note: '',
      is_brand_account: false,
      runs_on: 'runner_first',
    },
    refresh: accountRefresh,
    onDone: onClose,
  });
  const venue = form.field('venue_id');
  const handle = form.field('handle');
  const label = form.field('label');
  const note = form.field('note');
  const createdOn = form.field('created_on');
  const runsOn = form.field('runs_on');
  const isBrand = form.field('is_brand_account');
  const selectedId = venue.value ?? '';
  const query = search.trim().toLowerCase();
  const sorted = [...venues.items].sort((a, b) => {
    const aNet = a.community === null ? 0 : 1;
    const bNet = b.community === null ? 0 : 1;
    return aNet !== bNet ? aNet - bNet : a.name.localeCompare(b.name);
  });
  const filtered = sorted.filter((item) => {
    if (query === '') return true;
    return (
      item.name.toLowerCase().includes(query) ||
      item.network.toLowerCase().includes(query) ||
      (item.community ?? '').toLowerCase().includes(query)
    );
  });
  const selected = sorted.find((item) => item.id === selectedId);
  const visibleVenues =
    selected !== undefined && !filtered.some((item) => item.id === selected.id)
      ? [selected, ...filtered]
      : filtered;
  const venueOptions = visibleVenues.map((item) => ({
    value: item.id,
    label: item.community === null ? item.name : `${item.name} (${item.network})`,
  }));
  const missing = selectedId.trim() === '' || (handle.value ?? '').trim() === '';
  return (
    <Modal
      open
      strict
      title={t('accounts.add.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="add-account-modal"
      footer={
        <ActButton
          form={form}
          label={t('accounts.add.submit')}
          done={t('accounts.add.done')}
          kind="primary"
          anchor="add-account-submit"
          disabled={missing}
          reason={missing ? t('accounts.add.incomplete') : undefined}
        />
      }
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('accounts.add.about')}
        </Text>
        <Field label={t('accounts.add.venue_search')}>
          <Input
            type="search"
            value={search}
            onChange={setSearch}
            placeholder={t('accounts.add.venue_search_placeholder')}
            anchor="add-account-venue-search"
          />
        </Field>
        <Field
          label={t('accounts.add.venue')}
          hint={
            venues.state === 'loading'
              ? t('accounts.add.venue_loading')
              : venueOptions.length === 0
                ? t('accounts.add.venue_no_match')
                : t('accounts.add.venue_hint')
          }
          error={venue.error}
        >
          <Select
            options={venueOptions}
            value={selectedId === '' ? null : selectedId}
            onChange={venue.onChange}
            empty={
              venues.state === 'loading'
                ? t('accounts.add.venue_loading')
                : venueOptions.length === 0
                  ? t('accounts.add.venue_no_match')
                  : t('accounts.add.venue_empty')
            }
            closeLabel={words('answer.close')}
            anchor="add-account-venue"
          />
        </Field>
        <Field label={t('accounts.add.handle')} error={handle.error}>
          <Input
            value={handle.value ?? ''}
            onChange={handle.onChange}
            placeholder={t('accounts.add.handle_placeholder')}
            anchor="add-account-handle"
          />
        </Field>
        <Field label={t('accounts.add.label')} hint={t('accounts.add.label_hint')} error={label.error}>
          <Input value={label.value ?? ''} onChange={label.onChange} anchor="add-account-label" />
        </Field>
        <Field label={t('accounts.add.runs_on')} error={runsOn.error}>
          <Select
            options={runsOnOptions.map((value) => ({ value, label: t(runsOnWords[value]) }))}
            value={runsOn.value ?? 'runner_first'}
            onChange={runsOn.onChange}
            closeLabel={words('answer.close')}
            anchor="add-account-runs-on"
          />
        </Field>
        <Field
          label={t('accounts.add.created_on')}
          hint={t('accounts.add.created_on_hint')}
          error={createdOn.error}
        >
          <Input
            value={createdOn.value ?? ''}
            onChange={(next) => createdOn.onChange(next.trim() === '' ? undefined : next)}
            mono
            anchor="add-account-created-on"
          />
        </Field>
        <Field label={t('accounts.add.note')} error={note.error}>
          <Input value={note.value ?? ''} onChange={note.onChange} anchor="add-account-note" />
        </Field>
        <Checkbox
          label={t('accounts.add.brand')}
          detail={t('accounts.add.brand_detail')}
          checked={isBrand.value ?? false}
          onChange={isBrand.onChange}
        />
      </Col>
    </Modal>
  );
}
