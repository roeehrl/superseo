/** Hard bounces and complaints as a share of what was sent, over time and beside the limit, and each line today. */
import { useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Cols, Facts, Stack, Table, Text, useTheme } from '@superseo/ui';
import { Chart, Gap } from '@superseo/ui/charts';
import { type Detail, dot, lineColours, lineStateWords, lineWords } from './abuse.ts';
import { useShare } from './organizations.tsx';

const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);

/** Days of the organization's own calendar, so they are written as days and moved by no time zone. */
export function useDayAxis(): { format: (at: number) => string } {
  const { format } = useWords();
  return { format: (at) => format.day(new Date(at).toISOString()) };
}

function ShareChart({
  title,
  shares,
  limit,
  warn,
  counted,
  sent,
  least,
  anchor,
}: {
  title: string;
  shares: readonly { readonly day: string; readonly share: number | null }[];
  limit: number;
  warn?: number;
  /** The count itself, which is what says something while little was sent. */
  counted: number;
  sent: number;
  least: number;
  anchor: string;
}) {
  const { t, format } = useWords();
  const share = useShare();
  const x = useDayAxis();
  const { width } = useTheme();
  const now = shares.at(-1)?.share ?? null;
  const said = [t('adminAbuse.share.count', { count: counted }), share(now, sent)].join(dot);
  const rule = t('adminAbuse.share.limit', { share: format.percent(limit, 2) });
  const warnRule = warn === undefined ? null : t('adminAbuse.share.warn', { share: format.percent(warn, 2) });
  return (
    <Card title={title} level={3} note={said} anchor={anchor}>
      {sent < least ? (
        <Gap
          says={t('adminAbuse.against.too_few')}
          why={t('adminAbuse.share.too_few', { least: format.number(least) })}
        />
      ) : (
        <Chart
          form={width === 'phone' ? 'words' : 'drawing'}
          label={[said, ...(warnRule === null ? [] : [warnRule]), rule].join(dot)}
          series={[
            {
              id: 'share',
              label: title,
              kind: 'line',
              tone: 'ink',
              values: shares.map(({ day, share: y }) => ({ x: noon(day), y })),
            },
          ]}
          x={x}
          y={{ format: (value) => format.percent(value, 1) }}
          rules={[
            ...(warn === undefined || warnRule === null
              ? []
              : [{ at: warn, label: warnRule, tone: 'watch' as const }]),
            { at: limit, label: rule, tone: 'foul' },
          ]}
          words={{ at: t('adminAbuse.day'), gap: t('gap.not_in_yet') }}
          none={{ says: t('gap.not_in_yet'), why: t('adminAbuse.share.none') }}
          survey={{ from: [{ source: t('adminAbuse.source.mail') }] }}
        />
      )}
    </Card>
  );
}

export function AgainstLimits({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { by_day, counts, levels, against, signs } = detail;
  const least = levels.hard_bounce.rate_sent_least;
  const said = (value: number, unit: (typeof against)[number]['unit']) =>
    unit === 'percent' ? format.percent(value / 100, 2) : format.number(value);
  return (
    <Card
      title={t('adminAbuse.against.title', { name: detail.org_name })}
      level={2}
      note={t('adminAbuse.against.about', { count: by_day.length })}
      anchor="against"
    >
      <Stack>
        <Cols min={280}>
          <ShareChart
            title={t('adminAbuse.figure.bounces')}
            shares={by_day.map(({ day, hard_bounce_share: share }) => ({ day, share }))}
            limit={levels.hard_bounce.pause_rate_percent_over / 100}
            counted={counts.hard_bounces}
            sent={counts.sent}
            least={least}
            anchor="bounce-share"
          />
          <ShareChart
            title={t('adminAbuse.figure.complaints')}
            shares={by_day.map(({ day, complaint_share: share }) => ({ day, share }))}
            limit={signs.complaint_share_line}
            warn={levels.google_spam_rate_percent.warn / 100}
            counted={counts.complaints}
            sent={counts.sent}
            least={least}
            anchor="complaint-share"
          />
        </Cols>
        <Facts
          items={[
            { key: 'soft', term: t('adminAbuse.also.soft'), value: format.number(counts.soft_bounces) },
            { key: 'policy', term: t('adminAbuse.also.policy'), value: format.number(counts.policy_blocks) },
            {
              key: 'left',
              term: t('adminAbuse.also.unsubscribes'),
              value: format.number(counts.unsubscribes),
            },
          ]}
        />
        {against.length === 0 ? (
          <Text tone="dim">{t('adminAbuse.against.no_mailbox')}</Text>
        ) : (
          <Table
            label={t('adminAbuse.against.nearest')}
            rows={against}
            keyOf={({ key }) => key}
            anchorOf={({ key }) => `against-${key}`}
            minWidth={620}
            columns={[
              {
                key: 'line',
                head: t('adminAbuse.lines.line'),
                share: 2,
                text: ({ key }) => t(lineWords[key]),
                cell: ({ key, days: over }) => (
                  <Col gap={2}>
                    <Text>{t(lineWords[key])}</Text>
                    <Text size="small" tone="dim">
                      {t('adminAbuse.days', { count: over })}
                    </Text>
                  </Col>
                ),
              },
              {
                key: 'mailbox',
                head: t('adminAbuse.against.nearest_one'),
                cell: ({ mailbox }) => mailbox.label,
              },
              {
                key: 'value',
                head: t('adminAbuse.against.now'),
                numeric: true,
                cell: ({ value, unit }) =>
                  value === null ? t('adminAbuse.against.too_few') : said(value, unit),
              },
              {
                key: 'pauses',
                head: t('adminAbuse.lines.pauses'),
                numeric: true,
                cell: ({ pauses_at, unit }) => said(pauses_at, unit),
              },
              {
                key: 'state',
                head: t('adminAbuse.list.state'),
                text: ({ state }) => t(lineStateWords[state]),
                cell: ({ state }) => <Chip state={lineColours[state]}>{t(lineStateWords[state])}</Chip>,
              },
            ]}
          />
        )}
      </Stack>
    </Card>
  );
}
