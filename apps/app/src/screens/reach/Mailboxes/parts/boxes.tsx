/** Sending checks, mailbox detail card, daily cap chart, and ramp/resume controls. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, FaultNote, NotRefreshed, RefusalNote } from '@superseo/screens/answer';
import type { Read, ReadPages } from '@superseo/screens/data';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { useStandingName } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Cols,
  Grow,
  Link,
  Note,
  Progress,
  Row,
  Stack,
  Tag,
  Text,
  useTheme,
  Waiting,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import {
  checkNameWords,
  checkResultTone,
  checkResultWords,
  levelStateTone,
  levelStateWords,
  type MailboxDetail,
  type MailboxSummary,
  mailboxStateTone,
  resumedCapAfterSelfPause,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Mailboxes');

export function ChecksCard({
  mailbox,
  detailRead,
}: {
  mailbox: MailboxSummary;
  detailRead: Read<MailboxDetail>;
}) {
  const { t, format } = useWords();
  const check = useAct('outreach.mailbox_check', {
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get'],
  });

  const detail = detailRead.state === 'ready' && detailRead.data.id === mailbox.id ? detailRead.data : null;
  const checks = detail?.checks ?? [];
  const primaryChecks = checks.filter((c) => c.check === 'spf' || c.check === 'dkim' || c.check === 'dmarc');
  const otherChecks = checks.filter((c) => c.check !== 'spf' && c.check !== 'dkim' && c.check !== 'dmarc');

  return (
    <Card
      level={2}
      title={t('mailboxes.checks.title')}
      note={
        mailbox.checked_at
          ? t('mailboxes.checks.checked_at', { at: format.dateTime(mailbox.checked_at) })
          : undefined
      }
      anchor="checks"
      actions={
        <ActButton
          act={check}
          input={{ mailbox_id: mailbox.id }}
          label={t('mailboxes.check_now')}
          name={t('mailboxes.check_one', { address: mailbox.address })}
          size="small"
          icon="refresh"
          anchor={`check-${mailbox.id}`}
          elsewhere
        />
      }
      footer={
        <Text size="tiny" tone="faint">
          {t('mailboxes.checks.domain_note')}
        </Text>
      }
    >
      <Stack gap={12}>
        <ActAnswer act={check} label={t('mailboxes.check_now')} />
        {detailRead.state === 'loading' ? (
          <Waiting label={t('mailboxes.checks.title')} />
        ) : detailRead.state === 'refused' && detailRead.refusal !== null ? (
          <RefusalNote refusal={detailRead.refusal} />
        ) : detailRead.state === 'failed' && detailRead.fault !== null ? (
          <FaultNote fault={detailRead.fault} onRetry={detailRead.retry} />
        ) : (
          <NotRefreshed read={detailRead} />
        )}
        <Cols min={200} gap={12}>
          <Stack gap={4}>
            <Text size="tiny" tone="faint" weight={600}>
              {t('mailboxes.checks.sent_from')}
            </Text>
            <Text size="body" face="mono" weight={600}>
              {mailbox.domain}
            </Text>
            {detail?.opt_out ? (
              <Stack gap={2}>
                <Text size="tiny" tone="dim">
                  {`${t('mailboxes.checks.opt_out_host')}: ${detail.opt_out.host} · ${t(
                    detail.opt_out.is_own
                      ? 'mailboxes.checks.opt_out_own'
                      : 'mailboxes.checks.opt_out_platform',
                  )}`}
                </Text>
                {detail.opt_out.record_to_add ? (
                  <Text size="tiny" face="mono" tone="dim">
                    {`${t('mailboxes.checks.record_to_add')}: ${detail.opt_out.record_to_add.type} ${detail.opt_out.record_to_add.name} ${detail.opt_out.record_to_add.value}`}
                  </Text>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
          {primaryChecks.map((item) => (
            <Card key={item.check} ground="chart" label={t(checkNameWords[item.check])}>
              <Stack gap={4}>
                <Row wrap gap={8}>
                  <Text size="small" weight={600}>
                    {t(checkNameWords[item.check])}
                  </Text>
                  <Grow />
                  <Chip state={checkResultTone[item.result]}>{t(checkResultWords[item.result])}</Chip>
                </Row>
                {item.problem ? (
                  <Text size="tiny" tone="foul">
                    {item.problem}
                  </Text>
                ) : item.found ? (
                  <Text size="tiny" face="mono" tone="faint">
                    {item.found}
                  </Text>
                ) : null}
                {item.record_to_add ? (
                  <Text size="tiny" face="mono" tone="dim">
                    {`${t('mailboxes.checks.record_to_add')}: ${item.record_to_add.type} ${item.record_to_add.name} ${item.record_to_add.value}`}
                  </Text>
                ) : null}
              </Stack>
            </Card>
          ))}
        </Cols>
        {otherChecks.length > 0 ? (
          <Row wrap gap={6}>
            {otherChecks.map((item) => (
              <Tag
                key={item.check}
                look={item.result === 'failed' ? 'ink' : item.result === 'warning' ? 'land' : 'plain'}
              >
                {`${t(checkNameWords[item.check])}: ${t(checkResultWords[item.result])}`}
              </Tag>
            ))}
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

export function MailboxCardsRow({
  mailboxes,
  selectedId,
  detail,
  standings,
  onSelect,
  onPause,
  onSettings,
}: {
  mailboxes: readonly MailboxSummary[];
  selectedId: string | null;
  detail: MailboxDetail | null;
  standings: ReadPages<DataOf<'main', 'standing.list'>>;
  onSelect: (id: string) => void;
  onPause: (box: MailboxSummary) => void;
  onSettings: (box: MailboxSummary) => void;
}) {
  const { t, format, locale } = useWords();
  const { width } = useTheme();
  const go = useGo();
  const standingName = useStandingName();
  const resumeAct = useAct('outreach.mailbox_resume', {
    refresh: ['outreach.mailbox_list', 'outreach.mailbox_get', 'standing.list'],
  });
  const pauseWhyNot = useWhyNot('outreach.mailbox_pause');
  const updateWhyNot = useWhyNot('outreach.mailbox_update');

  return (
    <Stack gap={12}>
      <ActAnswer act={resumeAct} label={t('mailboxes.resume')} />
      {standings.state === 'refused' && standings.refusal !== null ? (
        <RefusalNote refusal={standings.refusal} />
      ) : standings.state === 'failed' && standings.fault !== null ? (
        <FaultNote fault={standings.fault} onRetry={standings.retry} />
      ) : (
        <NotRefreshed read={standings} />
      )}
      <Cols min={340} gap={16}>
        {mailboxes.map((box) => {
          const isSelected = box.id === selectedId;
          const boxDetail = isSelected && detail?.id === box.id ? detail : null;
          const isPaused = box.state === 'paused' || box.state === 'paused_itself';
          const boxStandings = standings.items.filter((s) => s.mailbox_id === box.id);
          const capShare = box.cap.today > 0 ? box.today.sent / box.cap.today : 0;
          const resumeInfo = boxDetail?.resume ?? null;
          const displayResumeCap =
            resumeInfo !== null
              ? resumeInfo.cap_after
              : box.state === 'paused_itself'
                ? resumedCapAfterSelfPause(box.cap)
                : box.cap.today;
          const resumeBlockedByDetail = resumeInfo !== null && !resumeInfo.may_you;
          const canResumeHere = !resumeBlockedByDetail && resumeAct.whyNot === null;
          const resumeLabel = t('mailboxes.resume_at', { cap: format.number(displayResumeCap) });

          return (
            <Card
              key={box.id}
              level={2}
              edge={
                box.state === 'paused_itself' || box.state === 'checks_failing'
                  ? 'foul'
                  : isSelected
                    ? 'sea'
                    : 'line'
              }
              title={box.address}
              note={[
                box.owner?.name ?? null,
                box.provider ?? null,
                box.connected_at ? t('mailboxes.box.connected', { day: format.day(box.connected_at) }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              anchor={`mailbox-${box.id}`}
              actions={
                <Row wrap gap={6}>
                  <Chip state={mailboxStateTone[box.state]}>{stateWord(locale, 'mailboxes', box.state)}</Chip>
                  {!isSelected ? (
                    <Button
                      label={t('mailboxes.inspect')}
                      name={t('mailboxes.inspect_one', { address: box.address })}
                      size="small"
                      kind="ghost"
                      onPress={() => onSelect(box.id)}
                    />
                  ) : null}
                </Row>
              }
              footer={
                <Row wrap gap={8}>
                  {box.state === 'ramping' || box.state === 'sending' ? (
                    <Button
                      label={t('mailboxes.pause')}
                      name={t('mailboxes.pause_one', { address: box.address })}
                      size="small"
                      disabled={pauseWhyNot !== null}
                      reason={pauseWhyNot ?? undefined}
                      call={{ operation: 'outreach.mailbox_pause', input: { mailbox_id: box.id } }}
                      onPress={() => onPause(box)}
                      anchor={`pause-btn-${box.id}`}
                    />
                  ) : null}
                  {isPaused ? (
                    <ActButton
                      act={resumeAct}
                      input={{ mailbox_id: box.id }}
                      label={resumeLabel}
                      name={t('mailboxes.resume_one', {
                        address: box.address,
                        cap: format.number(displayResumeCap),
                      })}
                      kind="primary"
                      size="small"
                      disabled={!canResumeHere}
                      reason={
                        resumeBlockedByDetail
                          ? (resumeInfo.why_not ?? t('mailboxes.box.resume_owner_rule'))
                          : undefined
                      }
                      anchor={`resume-${box.id}`}
                      elsewhere
                    />
                  ) : null}
                  <Button
                    label={t('mailboxes.settings')}
                    name={t('mailboxes.settings_one', { address: box.address })}
                    size="small"
                    kind="ghost"
                    disabled={updateWhyNot !== null}
                    reason={updateWhyNot ?? undefined}
                    call={{ operation: 'outreach.mailbox_update', input: { mailbox_id: box.id } }}
                    onPress={() => onSettings(box)}
                    anchor={`settings-${box.id}`}
                  />
                  {box.state === 'reconnect_needed' ? (
                    <Button
                      label={t('mailboxes.open_connections')}
                      size="small"
                      kind="primary"
                      href={go.to('Connections', {})}
                    />
                  ) : null}
                </Row>
              }
            >
              <Stack gap={16}>
                {box.platform_hold ? (
                  <Note
                    state="foul"
                    title={t('mailboxes.box.platform_hold', {
                      at: format.dateTime(box.platform_hold.since),
                    })}
                  />
                ) : null}
                {box.is_free_address ? <Note state="watch" title={t('mailboxes.box.free_address')} /> : null}
                {box.state === 'reconnect_needed' ? (
                  <Note state="foul" title={t('mailboxes.box.reconnect_note')} />
                ) : null}

                <Cols min={160} gap={12}>
                  <Stack gap={4}>
                    <Text size="tiny" tone="faint" weight={600}>
                      {t('mailboxes.box.today')}
                    </Text>
                    <Text size="body" face="mono" weight={600}>
                      {isPaused
                        ? t('mailboxes.box.today_paused')
                        : t('mailboxes.box.today_value', {
                            sent: format.number(box.today.sent),
                            planned: format.number(box.today.planned),
                          })}
                    </Text>
                    {isPaused ? null : (
                      <Progress
                        label={box.address}
                        share={capShare}
                        value={`${format.number(box.today.sent)} / ${format.number(box.cap.today)}`}
                      />
                    )}
                    <Text size="tiny" tone="faint">
                      {t('mailboxes.box.cap_today', { cap: format.number(box.cap.today) })}
                    </Text>
                  </Stack>

                  <Stack gap={4}>
                    <Text size="tiny" tone="faint" weight={600}>
                      {t('mailboxes.box.bounces')}
                    </Text>
                    <Text
                      size="body"
                      face="mono"
                      weight={600}
                      tone={box.health.level === 'stopped' ? 'foul' : 'ink'}
                    >
                      {box.last_28_days.hard_bounce_percent === null
                        ? t('mailboxes.box.bounces_value', {
                            bounces: format.number(box.last_28_days.hard_bounces),
                            sent: format.number(box.last_28_days.sent),
                          })
                        : t('mailboxes.box.bounces_rate', {
                            bounces: format.number(box.last_28_days.hard_bounces),
                            sent: format.number(box.last_28_days.sent),
                            rate: format.percent(box.last_28_days.hard_bounce_percent / 100),
                          })}
                    </Text>
                    <Text size="tiny" tone="faint">
                      {t('mailboxes.box.bounces_limit')}
                    </Text>
                  </Stack>

                  <Stack gap={4}>
                    <Text size="tiny" tone="faint" weight={600}>
                      {t('mailboxes.box.complaints')}
                    </Text>
                    <Text size="body" face="mono" weight={600}>
                      {format.number(box.last_28_days.complaints)}
                    </Text>
                    <Text size="tiny" tone="faint">
                      {t('mailboxes.box.complaints_limit')}
                    </Text>
                  </Stack>
                </Cols>

                <Text size="tiny" tone="dim">
                  {t('mailboxes.box.ramp_step', {
                    step: format.number(box.cap.ramp_step),
                    of: format.number(8),
                    cap: format.number(box.cap.today),
                  })}
                  {boxDetail?.ramp.next
                    ? ` · ${t('mailboxes.box.ramp_next', {
                        cap: format.number(boxDetail.ramp.next.cap),
                        day: boxDetail.ramp.next.on ? format.day(boxDetail.ramp.next.on) : '—',
                      })}`
                    : ''}
                </Text>

                {box.state === 'paused_itself' ? (
                  <Note
                    state="watch"
                    title={t('mailboxes.box.paused_itself_note', {
                      cap: format.number(displayResumeCap),
                    })}
                    actions={
                      <Button
                        label={t('mailboxes.open_chats')}
                        size="small"
                        kind="ghost"
                        href={go.to('Chats', {})}
                      />
                    }
                  >
                    <Stack gap={4}>
                      <Text size="small">{t('mailboxes.box.resume_owner_rule')}</Text>
                      {resumeInfo?.not_before ? (
                        <Text size="tiny" tone="dim">
                          {t('mailboxes.box.resume_not_before', {
                            at: format.dateTime(resumeInfo.not_before),
                          })}
                        </Text>
                      ) : null}
                      {resumeInfo?.why_not ? (
                        <Text size="tiny" tone="dim">
                          {resumeInfo.why_not}
                        </Text>
                      ) : null}
                    </Stack>
                  </Note>
                ) : box.state === 'paused' && resumeInfo ? (
                  <Note
                    state="plain"
                    title={t('mailboxes.box.paused_note', {
                      cap: format.number(resumeInfo.cap_after),
                    })}
                  />
                ) : null}

                {boxDetail ? (
                  <Chart
                    label={t('mailboxes.chart.label', { address: box.address })}
                    form={width === 'phone' ? 'words' : 'drawing'}
                    anchor={`chart-${box.id}`}
                    series={[
                      {
                        id: 'sent',
                        label: t('mailboxes.chart.sent'),
                        kind: 'bar',
                        tone: 'ink',
                        values: boxDetail.days.map((d) => ({
                          x: new Date(`${d.day}T00:00:00.000Z`).getTime(),
                          y: d.sent,
                        })),
                      },
                      {
                        id: 'cap',
                        label: t('mailboxes.chart.cap'),
                        kind: 'line',
                        tone: 'ours',
                        values: boxDetail.days.map((d) => ({
                          x: new Date(`${d.day}T00:00:00.000Z`).getTime(),
                          y: d.cap,
                        })),
                      },
                    ]}
                    x={{ format: (val) => format.day(new Date(val).toISOString().slice(0, 10)) }}
                    y={{ format: (val) => format.number(val), whole: true }}
                    words={{ at: t('mailboxes.chart.at'), gap: t('mailboxes.chart.gap') }}
                    none={{
                      says: t('mailboxes.chart.empty_title'),
                      why: t('mailboxes.chart.empty_why'),
                      close: {
                        label: t('mailboxes.chart.empty_close'),
                        onPress: () => onSelect(box.id),
                      },
                    }}
                    survey={{
                      from: [
                        {
                          source: t('mailboxes.chart.survey_source'),
                          date:
                            boxDetail.days.length > 0
                              ? format.day(boxDetail.days[boxDetail.days.length - 1]?.day ?? box.state_since)
                              : format.day(box.state_since),
                        },
                      ],
                    }}
                  />
                ) : null}

                {boxDetail ? (
                  <Stack gap={6}>
                    <Text size="tiny" tone="faint" weight={600}>
                      {t('mailboxes.box.carries')}
                    </Text>
                    {boxDetail.sequences.length === 0 ? (
                      <Text size="tiny" tone="dim">
                        {t('mailboxes.box.no_sequences')}
                      </Text>
                    ) : (
                      boxDetail.sequences.map((seq) => (
                        <Row key={seq.id} wrap gap={8}>
                          <Link href={go.to('SequenceDetail', { sequence: seq.id })}>
                            <Text size="small" weight={600}>
                              {seq.name}
                            </Text>
                          </Link>
                          <Chip state="plain">{stateWord(locale, 'sequences', seq.state)}</Chip>
                          <Grow />
                          <Text size="tiny" face="mono" tone="faint">
                            {t('mailboxes.box.seq_cap_day', { cap: format.number(seq.cap_per_day) })}
                          </Text>
                        </Row>
                      ))
                    )}
                    {boxStandings.length > 0 ? (
                      <Stack gap={4}>
                        <Text size="tiny" tone="faint" weight={600}>
                          {t('mailboxes.box.standing_title')}
                        </Text>
                        {boxStandings.map((st) => (
                          <Row key={st.id} wrap gap={8}>
                            <Link href={go.to('StandingApprovalDetail', { standing: st.id })}>
                              <Text size="small">{standingName(st)}</Text>
                            </Link>
                            <Chip state={st.state === 'paused' ? 'watch' : 'sea'}>
                              {stateWord(locale, 'standing_approvals', st.state)}
                            </Chip>
                          </Row>
                        ))}
                      </Stack>
                    ) : null}
                  </Stack>
                ) : null}
              </Stack>
            </Card>
          );
        })}
      </Cols>
    </Stack>
  );
}

export function LimitsCard({ detail }: { detail: MailboxDetail }) {
  const { t, format } = useWords();
  const labelFor = (level: MailboxDetail['levels'][number]) => {
    switch (level.key) {
      case 'hard_bounces_day':
        return t('mailboxes.limits.key.hard_bounces_day');
      case 'hard_bounces_days':
        return t('mailboxes.limits.key.hard_bounces_days', { days: level.days });
      case 'hard_bounce_rate':
        return t('mailboxes.limits.key.hard_bounce_rate', { days: level.days });
      case 'policy_blocks_day':
        return t('mailboxes.limits.key.policy_blocks_day');
      case 'complaints_days':
        return t('mailboxes.limits.key.complaints_days', { days: level.days });
      case 'google_spam_rate':
        return t('mailboxes.limits.key.google_spam_rate', { days: level.days });
    }
  };
  const fmt = (unit: 'count' | 'percent', val: number) =>
    unit === 'percent' ? format.percent(val / 100) : format.number(val);

  return (
    <Card
      title={t('mailboxes.limits.title')}
      anchor="limits"
      footer={
        <Text size="tiny" tone="faint">
          {t('mailboxes.limits.footer')}
        </Text>
      }
    >
      <Cols min={240} gap={12}>
        {detail.levels.map((level) => (
          <Card key={level.key} ground="chart" label={labelFor(level)}>
            <Stack gap={4}>
              <Row wrap gap={8}>
                <Text size="small" weight={600}>
                  {labelFor(level)}
                </Text>
                <Grow />
                <Chip state={levelStateTone[level.state]}>{t(levelStateWords[level.state])}</Chip>
              </Row>
              <Text size="body" face="mono" weight={600}>
                {level.value === null ? t('mailboxes.limits.none_reported') : fmt(level.unit, level.value)}
              </Text>
              <Text size="tiny" tone="faint">
                {[
                  level.warns_at !== null
                    ? t('mailboxes.limits.warns', { value: fmt(level.unit, level.warns_at) })
                    : null,
                  t('mailboxes.limits.pauses', { value: fmt(level.unit, level.pauses_at) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Stack>
          </Card>
        ))}
      </Cols>
    </Card>
  );
}
