/** One runner drawer: heartbeats, sessions (counts and times only), channel switch, and refuse/lift refusal. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Card, Chip, Col, Drawer, Facts, Field, Input, Link, Select, Stack, Table, Text } from '@superseo/ui';
import {
  channelWords,
  healthState,
  healthWords,
  type RunnerDetail,
  type RunnerRange,
  refreshRunners,
  sessionKindWords,
  sessionStateWords,
} from './runners.ts';

const { useRead, useForm, useGo } = screenHooks('AdminRunners');

const channels = ['stable', 'early', 'pinned'] as const;

function ChannelCard({ runner }: { runner: RunnerDetail }) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('runner.channel_set', {
    initial: { org_id: runner.org_id, runner_id: runner.id, update_channel: runner.update_channel },
    source: { update_channel: runner.update_channel },
    refresh: refreshRunners,
  });
  const channel = form.field('update_channel');

  return (
    <Card title={t('adminRunners.one.channel_title')} level={3} anchor="runner-channel">
      <Col gap={12}>
        <ChangedNote changed={form.changed} labels={{ update_channel: t('adminRunners.one.channel') }} />
        <Select
          label={t('adminRunners.one.channel')}
          value={channel.value ?? runner.update_channel}
          onChange={(value) => channel.onChange(value)}
          options={channels.map((value) => ({ value, label: t(channelWords[value]) }))}
          closeLabel={words('answer.close')}
          anchor="channel-select"
        />
        <ActButton
          form={form}
          label={t('adminRunners.one.channel_save')}
          done={t('adminRunners.one.channel_done')}
          kind="ink"
          anchor="channel-save"
        />
      </Col>
    </Card>
  );
}

function RefuseCard({ runner }: { runner: RunnerDetail }) {
  const { t } = useWords();
  const isRefused = runner.refused !== null;
  const form = useForm('runner.refuse', {
    initial: { org_id: runner.org_id, runner_id: runner.id, refused: !isRefused, reason: '' },
    refresh: refreshRunners,
  });
  const reason = form.field('reason');
  const tooShort = (reason.value ?? '').trim().length < 3;

  return (
    <Card
      title={t(isRefused ? 'adminRunners.one.lift_title' : 'adminRunners.one.refuse_title')}
      level={3}
      anchor="runner-refuse"
    >
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t(isRefused ? 'adminRunners.one.lift_about' : 'adminRunners.one.refuse_about')}
        </Text>
        <Field
          label={t('adminRunners.one.refuse_reason')}
          hint={t('adminRunners.one.refuse_reason_hint')}
          error={reason.error}
        >
          <Input value={reason.value ?? ''} onChange={reason.onChange} anchor="refuse-reason" />
        </Field>
        <ActButton
          form={form}
          label={t(isRefused ? 'adminRunners.one.lift_submit' : 'adminRunners.one.refuse_submit')}
          done={t(isRefused ? 'adminRunners.one.lift_done' : 'adminRunners.one.refuse_done')}
          kind={isRefused ? 'ink' : 'danger'}
          anchor="refuse-submit"
          disabled={tooShort}
          reason={tooShort ? t('adminRunners.one.refuse_reason_first') : undefined}
        />
      </Col>
    </Card>
  );
}

export function OneRunner({
  id,
  orgId,
  listState,
  listLoadingMore,
  range,
  onClose,
}: {
  id: string;
  orgId: string | null;
  listState: 'loading' | 'ready' | 'refused' | 'failed' | 'idle';
  listLoadingMore: boolean;
  range: RunnerRange;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const go = useGo();
  const read = useRead('runner.get', orgId === null ? null : { org_id: orgId, runner_id: id, range }, {
    events: [],
  });
  const isResolving = orgId === null && (listState === 'loading' || listLoadingMore);
  const isGone =
    (orgId === null && !isResolving) || (read.state === 'refused' && read.refusal.reason === 'not_found');

  return (
    <Drawer
      open
      title={read.state === 'ready' ? read.data.label : t('screen.AdminRunners')}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-runner"
    >
      {isResolving ? (
        <Text tone="dim">{t('adminRunners.one.loading')}</Text>
      ) : isGone ? (
        <Text>{t('adminRunners.one.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(runner) => (
            <Stack gap={16}>
              <Facts
                items={[
                  {
                    key: 'org',
                    term: t('adminRunners.one.org'),
                    value: (
                      <Link href={go.to('AdminCustomers', { org: runner.org_id })}>{runner.org_name}</Link>
                    ),
                  },
                  {
                    key: 'health',
                    term: t('adminRunners.one.health'),
                    value: <Chip state={healthState[runner.health]}>{t(healthWords[runner.health])}</Chip>,
                  },
                  {
                    key: 'version',
                    term: t('adminRunners.one.version'),
                    value: (
                      <Text size="small" face="mono">
                        {runner.version ?? '—'}
                      </Text>
                    ),
                  },
                  {
                    key: 'channel',
                    term: t('adminRunners.one.channel'),
                    value: t(channelWords[runner.update_channel]),
                  },
                  {
                    key: 'online',
                    term: t('adminRunners.one.online_percent'),
                    value:
                      runner.heartbeats.online_percent === null
                        ? '—'
                        : `${format.number(runner.heartbeats.online_percent)}%`,
                  },
                  {
                    key: 'seen',
                    term: t('adminRunners.one.last_seen'),
                    value:
                      runner.last_seen_at === null
                        ? t('adminRunners.list.never')
                        : format.dateTime(runner.last_seen_at),
                  },
                  ...(runner.refused === null
                    ? []
                    : [
                        {
                          key: 'refused',
                          term: t('adminRunners.one.refused'),
                          value:
                            runner.refused.by === null
                              ? t('adminRunners.one.refused_at', {
                                  at: format.dateTime(runner.refused.at),
                                  reason: runner.refused.reason,
                                })
                              : t('adminRunners.one.refused_by', {
                                  at: format.dateTime(runner.refused.at),
                                  by: runner.refused.by,
                                  reason: runner.refused.reason,
                                }),
                        },
                      ]),
                ]}
              />
              <Card title={t('adminRunners.one.release_title')} level={3} anchor="runner-release">
                {runner.release === null ? (
                  <Text size="small" tone="dim">
                    {t('adminRunners.one.release_none')}
                  </Text>
                ) : (
                  <Facts
                    items={[
                      {
                        key: 'signature',
                        term: t('adminRunners.one.release_signature'),
                        value: (
                          <Chip state={runner.release.signature_ok ? 'fair' : 'foul'}>
                            {t(
                              runner.release.signature_ok
                                ? 'adminRunners.one.release_sig_ok'
                                : 'adminRunners.one.release_sig_bad',
                            )}
                          </Chip>
                        ),
                      },
                      {
                        key: 'digest',
                        term: t('adminRunners.one.release_digest'),
                        value: (
                          <Text size="small" face="mono">
                            {runner.release.digest}
                          </Text>
                        ),
                      },
                      {
                        key: 'key',
                        term: t('adminRunners.one.release_key'),
                        value: (
                          <Text size="small" face="mono">
                            {runner.release.signing_key_id}
                          </Text>
                        ),
                      },
                      {
                        key: 'released',
                        term: t('adminRunners.one.release_released'),
                        value:
                          runner.release.released_at === null
                            ? '—'
                            : format.dateTime(runner.release.released_at),
                      },
                      {
                        key: 'installed',
                        term: t('adminRunners.one.release_installed'),
                        value:
                          runner.release.installed_at === null
                            ? '—'
                            : format.dateTime(runner.release.installed_at),
                      },
                    ]}
                  />
                )}
              </Card>
              <Card title={t('adminRunners.one.off_title')} level={3}>
                {runner.heartbeats.off.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('adminRunners.one.off_none')}
                  </Text>
                ) : (
                  <Col gap={4}>
                    {runner.heartbeats.off.map((period) => (
                      <Text key={period.from} size="small" face="mono">
                        {t('adminRunners.one.off_span', {
                          from: format.dateTime(period.from),
                          until: period.until === null ? '—' : format.dateTime(period.until),
                        })}
                      </Text>
                    ))}
                  </Col>
                )}
              </Card>
              <Card
                title={t('adminRunners.one.sessions_title', { count: runner.sessions_in_range.total })}
                note={t('adminRunners.one.sessions_note', {
                  challenged: format.number(runner.sessions_in_range.challenged),
                })}
                level={3}
                body="flush"
              >
                {runner.sessions.length === 0 ? (
                  <Col pad={16}>
                    <Text size="small" tone="dim">
                      {t('adminRunners.one.sessions_none')}
                    </Text>
                  </Col>
                ) : (
                  <Table
                    label={t('adminRunners.one.sessions_title', { count: runner.sessions_in_range.total })}
                    rows={runner.sessions}
                    keyOf={({ session_id }) => session_id}
                    minWidth={520}
                    columns={[
                      {
                        key: 'kind',
                        head: t('adminRunners.one.session_kind'),
                        cell: ({ kind }) => <Text size="small">{t(sessionKindWords[kind])}</Text>,
                      },
                      {
                        key: 'state',
                        head: t('adminRunners.one.session_state'),
                        cell: ({ state }) => <Chip>{t(sessionStateWords[state])}</Chip>,
                      },
                      {
                        key: 'started',
                        head: t('adminRunners.one.session_started'),
                        cell: ({ started_at }) => (
                          <Text size="small" face="mono">
                            {format.dateTime(started_at)}
                          </Text>
                        ),
                      },
                      {
                        key: 'length',
                        head: t('adminRunners.one.session_length'),
                        cell: ({ length_seconds }) => (
                          <Text size="small" face="mono">
                            {`${format.number(length_seconds)} s`}
                          </Text>
                        ),
                      },
                      {
                        key: 'checks',
                        head: t('adminRunners.one.session_checks'),
                        cell: ({ bot_checks }) => (
                          <Text size="small" face="mono">
                            {format.number(bot_checks)}
                          </Text>
                        ),
                      },
                    ]}
                  />
                )}
              </Card>
              <ChannelCard key={runner.id} runner={runner} />
              <RefuseCard key={`rf-${runner.refused !== null}`} runner={runner} />
            </Stack>
          )}
        </Reading>
      )}
    </Drawer>
  );
}
