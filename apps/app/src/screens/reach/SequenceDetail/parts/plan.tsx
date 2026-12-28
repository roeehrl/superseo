/** Sending plan chart and release card for SequenceDetail. */
import { FaultNote, NotRefreshed, RefusalNote } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName, dayIn, useStandingName } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Facts,
  Link,
  Note,
  Row,
  Stack,
  Tag,
  Text,
  useTheme,
  Waiting,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import type {
  SequenceApprovalData,
  SequenceDetailData,
  SequencePreviewData,
  SequenceStandingData,
} from './shared.ts';

const { useGo } = screenHooks('SequenceDetail');

export function SendingPlanCard({
  sequence,
  previewRead,
  onEdit,
}: {
  sequence: SequenceDetailData;
  previewRead: Read<SequencePreviewData>;
  onEdit: () => void;
}) {
  const { t, format } = useWords();
  const { clock, platform } = useEngine();
  const { width } = useTheme();
  const preview = previewRead.state === 'ready' ? previewRead.data : null;

  const dayRows =
    sequence.days.length > 0
      ? sequence.days
      : (preview?.plan.days ?? []).map((d) => ({ day: d.day, sent: 0, planned: d.sends }));

  const points = dayRows.map((d) => ({
    x: new Date(`${d.day}T00:00:00.000Z`).getTime(),
    sent: d.sent,
    planned: d.planned,
  }));
  const todayStr = dayIn(clock.now().getTime(), platform.device.timeZone);
  const todayMs = new Date(`${todayStr}T00:00:00.000Z`).getTime();
  const firstDayMs = points[0]?.x ?? null;
  const lastDayMs = points.at(-1)?.x ?? null;
  const todayMarks =
    firstDayMs !== null && lastDayMs !== null && todayMs >= firstDayMs && todayMs <= lastDayMs
      ? [{ id: 'today', at: todayMs, label: t('sequenceDetail.plan.today'), tone: 'agent' as const }]
      : [];
  const weekendSpans: { from: number; to: number; kind: 'aside'; label?: string }[] = [];
  if (firstDayMs !== null && lastDayMs !== null) {
    for (let ms = firstDayMs; ms <= lastDayMs; ms += 86_400_000) {
      if (new Date(ms).getUTCDay() === 6) {
        const endMs = Math.min(lastDayMs, ms + 86_400_000);
        if (endMs > ms) {
          weekendSpans.push({
            from: ms,
            to: endMs,
            kind: 'aside',
            label: t('sequenceDetail.plan.weekend'),
          });
        }
      }
    }
  }

  const mailboxCap = preview?.plan.mailbox_cap ?? null;
  const rules = [
    {
      at: sequence.cap_per_day,
      label: `${t('sequenceDetail.plan.cap')}: ${format.number(sequence.cap_per_day)}`,
      tone: 'ours' as const,
      dashed: true,
    },
    ...(mailboxCap === null
      ? []
      : [
          {
            at: mailboxCap,
            label: `${t('sequenceDetail.plan.mailbox_cap')}: ${format.number(mailboxCap)}`,
            tone: 'quiet' as const,
            dashed: true,
          },
        ]),
  ];

  const footer = [
    mailboxCap === null
      ? `${t('sequenceDetail.plan.cap')}: ${format.number(sequence.cap_per_day)}`
      : t('sequenceDetail.plan.footer', {
          cap: format.number(sequence.cap_per_day),
          mailboxCap: format.number(mailboxCap),
        }),
    ...(preview && preview.plan.people_not_placed > 0
      ? [t('sequenceDetail.plan.not_placed', { count: preview.plan.people_not_placed })]
      : []),
    ...(preview
      ? [
          t('sequenceDetail.plan.expected', {
            least: format.number(preview.expect.replies.least),
            most: format.number(preview.expect.replies.most),
            interested: format.number(preview.expect.interested),
            basis: t(
              preview.expect.based_on === 'own'
                ? 'sequenceDetail.plan.basis_own'
                : 'sequenceDetail.plan.basis_vendor',
            ),
          }),
        ]
      : []),
  ].join(' · ');

  return (
    <Card
      level={2}
      title={t('sequenceDetail.plan.title')}
      anchor="plan"
      footer={
        <Text size="tiny" tone="faint">
          {footer}
        </Text>
      }
    >
      <Stack gap={12}>
        {previewRead.state === 'refused' && previewRead.refusal !== null ? (
          <RefusalNote refusal={previewRead.refusal} />
        ) : previewRead.state === 'failed' && previewRead.fault !== null ? (
          <FaultNote fault={previewRead.fault} onRetry={previewRead.retry} />
        ) : (
          <NotRefreshed read={previewRead} />
        )}
        {preview && preview.problems.length > 0 && sequence.state === 'draft' ? (
          <Note title={t('sequenceDetail.plan.problem')} state="watch">
            <Stack gap={4}>
              {preview.problems.map((problem) => (
                <Text key={problem} size="small">
                  {problem}
                </Text>
              ))}
            </Stack>
          </Note>
        ) : null}
        <Chart
          label={t('sequenceDetail.plan.chart_label', { cap: format.number(sequence.cap_per_day) })}
          form={width === 'phone' ? 'words' : 'drawing'}
          anchor="plan-chart"
          series={[
            {
              id: 'sent',
              label: t('sequenceDetail.plan.sent'),
              kind: 'bar',
              tone: 'ink',
              values: points.map((p) => ({ x: p.x, y: p.sent })),
            },
            {
              id: 'planned',
              label: t('sequenceDetail.plan.planned'),
              kind: 'bar',
              tone: 'mute',
              values: points.map((p) => ({ x: p.x, y: p.planned })),
            },
          ]}
          rules={rules}
          marks={todayMarks}
          spans={weekendSpans}
          x={{ format: (val) => format.day(new Date(val).toISOString().slice(0, 10)) }}
          y={{ format: (val) => format.number(val), whole: true }}
          words={{
            at: t('sequenceDetail.plan.at'),
            gap: t('sequenceDetail.plan.gap'),
          }}
          none={{
            says: t('sequenceDetail.plan.empty_title'),
            why: t('sequenceDetail.plan.empty_why'),
            close: {
              label: t('sequenceDetail.plan.empty_close'),
              onPress: onEdit,
            },
          }}
          survey={{
            from: [
              {
                source: t('sequenceDetail.plan.survey_source'),
                date:
                  dayRows.length > 0
                    ? format.day(dayRows[dayRows.length - 1]?.day ?? sequence.state_since)
                    : format.day(sequence.state_since),
              },
            ],
          }}
        />
      </Stack>
    </Card>
  );
}

export function ReleaseCard({
  sequence,
  previewRead,
  approvalRead,
  standingRead,
}: {
  sequence: SequenceDetailData;
  previewRead: Read<SequencePreviewData>;
  approvalRead: Read<SequenceApprovalData>;
  standingRead: Read<SequenceStandingData>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const standingName = useStandingName();
  const release = sequence.release;
  const preview = previewRead.state === 'ready' ? previewRead.data : null;
  const approval = approvalRead.state === 'ready' ? approvalRead.data : null;
  const standing = standingRead.state === 'ready' ? standingRead.data : null;

  const isStanding = release?.kind === 'standing' && release.standing_approval !== null;
  const title = !release
    ? t('sequenceDetail.release.title_draft')
    : isStanding
      ? t('sequenceDetail.release.title_standing')
      : release.approved
        ? t('sequenceDetail.release.title_once')
        : t('sequenceDetail.release.title_waiting');

  const costValue =
    sequence.prepared_cost_micros !== null
      ? format.money(sequence.prepared_cost_micros)
      : t('sequenceDetail.release.cost_none');

  return (
    <Card
      level={2}
      title={title}
      anchor="release"
      actions={
        release ? (
          isStanding && release.standing_approval ? (
            <Button
              label={t('sequenceDetail.open_standing')}
              size="small"
              kind="ghost"
              href={go.to('StandingApprovalDetail', { standing: release.standing_approval.id })}
              anchor="open-standing"
            />
          ) : (
            <Button
              label={t('sequenceDetail.open_approval')}
              size="small"
              kind="ghost"
              href={go.to('ApprovalDetail', { approval: release.approval_id })}
              anchor="open-approval"
            />
          )
        ) : undefined
      }
    >
      {!release ? (
        <Stack gap={12}>
          {previewRead.state === 'loading' ? (
            <Waiting label={t('sequenceDetail.release.title_draft')} />
          ) : previewRead.state === 'refused' && previewRead.refusal !== null ? (
            <RefusalNote refusal={previewRead.refusal} />
          ) : previewRead.state === 'failed' && previewRead.fault !== null ? (
            <FaultNote fault={previewRead.fault} onRetry={previewRead.retry} />
          ) : (
            <NotRefreshed read={previewRead} />
          )}
          <Text size="small" tone="dim">
            {t('sequenceDetail.release.draft_note')}
          </Text>
          <Facts
            items={[
              {
                key: 'fingerprint',
                term: t('sequenceDetail.release.fingerprint'),
                value: preview?.fingerprint ?? t('sequenceDetail.release.fingerprint_pending'),
              },
              {
                key: 'cost',
                term: t('sequenceDetail.release.cost'),
                value: costValue,
                anchor: 'prepared-cost',
              },
            ]}
          />
          {preview?.may_start ? <Chip state="fair">{t('sequenceDetail.release.may_start')}</Chip> : null}
        </Stack>
      ) : isStanding && release.standing_approval ? (
        <Stack gap={12}>
          {standingRead.state === 'loading' ? (
            <Waiting label={t('sequenceDetail.release.standing_label')} />
          ) : standingRead.state === 'refused' && standingRead.refusal !== null ? (
            <RefusalNote refusal={standingRead.refusal} />
          ) : standingRead.state === 'failed' && standingRead.fault !== null ? (
            <FaultNote fault={standingRead.fault} onRetry={standingRead.retry} />
          ) : (
            <NotRefreshed read={standingRead} />
          )}
          <Row wrap gap={8}>
            <Chip state="sea">{t('sequenceDetail.release.standing_label')}</Chip>
            <Tag>
              {t('sequenceDetail.release.standing_ends', {
                day: format.day(release.standing_approval.ends_at),
              })}
            </Tag>
          </Row>
          {standing ? (
            <Stack gap={4}>
              <Text size="body" weight={600}>
                {standingName(standing)}
              </Text>
              <Text size="small" tone="dim">
                {standing.sentence}
              </Text>
            </Stack>
          ) : null}
          <Facts
            items={[
              ...(standing?.given_by
                ? [
                    {
                      key: 'given_by',
                      term: t('sequenceDetail.release.given_by'),
                      value: <ActorName actor={standing.given_by} />,
                    },
                  ]
                : []),
              {
                key: 'entered',
                term: t('sequenceDetail.release.people_entered'),
                value: t('sequenceDetail.release.people_entered_value', {
                  count: release.people_entered,
                }),
                anchor: 'people-entered',
              },
              ...(standing
                ? [
                    {
                      key: 'caps',
                      term: t('sequenceDetail.release.caps'),
                      value: [
                        standing.caps.per_day !== null
                          ? t('sequenceDetail.release.caps_day', { count: standing.caps.per_day })
                          : null,
                        standing.caps.per_week !== null
                          ? t('sequenceDetail.release.caps_week', { count: standing.caps.per_week })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    },
                  ]
                : []),
              {
                key: 'sends',
                term: t('sequenceDetail.release.sends'),
                value: t('sequenceDetail.release.sends_value', {
                  done: format.number(release.sends_done),
                  most: format.number(release.sends_most),
                }),
              },
              {
                key: 'fingerprint',
                term: t('sequenceDetail.release.fingerprint'),
                value: (
                  <Text size="small" face="mono">
                    {release.fingerprint}
                  </Text>
                ),
              },
              {
                key: 'cost',
                term: t('sequenceDetail.release.cost'),
                value: costValue,
                anchor: 'prepared-cost',
              },
            ]}
          />
        </Stack>
      ) : (
        <Stack gap={12}>
          {approvalRead.state === 'loading' ? (
            <Waiting label={t('sequenceDetail.release.title_waiting')} />
          ) : approvalRead.state === 'refused' && approvalRead.refusal !== null ? (
            <RefusalNote refusal={approvalRead.refusal} />
          ) : approvalRead.state === 'failed' && approvalRead.fault !== null ? (
            <FaultNote fault={approvalRead.fault} onRetry={approvalRead.retry} />
          ) : (
            <NotRefreshed read={approvalRead} />
          )}
          {release.approved ? (
            <Stack gap={2}>
              <Text size="body" weight={600}>
                {t('sequenceDetail.release.approved_by', {
                  actor: release.approved.by?.name ?? t('sequenceDetail.release.unknown_actor'),
                })}
              </Text>
              <Text size="small" tone="dim">
                {t('sequenceDetail.release.approved_at', {
                  at: format.dateTime(release.approved.at),
                })}
              </Text>
            </Stack>
          ) : null}
          <Facts
            items={[
              {
                key: 'fingerprint',
                term: t('sequenceDetail.release.fingerprint'),
                value: (
                  <Text size="small" face="mono">
                    {release.fingerprint}
                  </Text>
                ),
              },
              {
                key: 'asked',
                term: t('sequenceDetail.release.asked_by'),
                value: release.asked.by ? (
                  <ActorName actor={release.asked.by} />
                ) : (
                  t('sequenceDetail.release.unknown_actor')
                ),
              },
              ...(release.expires_at
                ? [
                    {
                      key: 'expires',
                      term: t('sequenceDetail.release.expires'),
                      value: format.dateTime(release.expires_at),
                    },
                  ]
                : []),
              ...(release.leaves_at
                ? [
                    {
                      key: 'leaves',
                      term: t('sequenceDetail.release.leaves'),
                      value: format.dateTime(release.leaves_at),
                    },
                  ]
                : []),
              {
                key: 'sends',
                term: t('sequenceDetail.release.sends'),
                value: t('sequenceDetail.release.sends_value', {
                  done: format.number(release.sends_done),
                  most: format.number(release.sends_most),
                }),
              },
              {
                key: 'cost',
                term: t('sequenceDetail.release.cost'),
                value: (
                  <Row wrap gap={8}>
                    <Text size="small" face="mono">
                      {costValue}
                    </Text>
                    {approval?.asked.run_id ? (
                      <Link href={go.to('RunDetail', { run: approval.asked.run_id })}>
                        <Text size="small">{t('sequenceDetail.open_run')}</Text>
                      </Link>
                    ) : null}
                  </Row>
                ),
                anchor: 'prepared-cost',
              },
            ]}
          />
          <Note title={t('sequenceDetail.release.note')} state="magenta" />
        </Stack>
      )}
    </Card>
  );
}
