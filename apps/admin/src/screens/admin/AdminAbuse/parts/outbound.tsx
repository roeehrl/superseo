/** What left for one organization each day, by its way out, what a check stopped before, and what happened since. */
import { checkWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Cols, Empty, HBar, Link, Stack, Table, Text, Timeline, useTheme } from '@superseo/ui';
import { Chart, type Tone } from '@superseo/ui/charts';
import { type Detail, dot } from './abuse.ts';
import { useDayAxis } from './against.tsx';

const { useGo } = screenHooks('AdminAbuse');

type Route = Detail['ways_out'][number]['route'];

const routes = [
  { key: 'email', tone: 'ink' },
  { key: 'api', tone: 'agent' },
  { key: 'pull_request', tone: 'fair' },
  { key: 'browser', tone: 'watch' },
  { key: 'by_hand', tone: 'mute' },
] as const satisfies readonly { readonly key: Route; readonly tone: Tone }[];

const routeWords = {
  email: 'adminAbuse.route.email',
  api: 'adminAbuse.route.api',
  pull_request: 'adminAbuse.route.pull_request',
  browser: 'adminAbuse.route.browser',
  by_hand: 'adminAbuse.route.by_hand',
} as const satisfies Record<Route, string>;

const eventWords = {
  'mailbox.connected': 'adminAbuse.event.connected',
  'mailbox.checks_passed': 'adminAbuse.event.checks_passed',
  'mailbox.check_failed': 'adminAbuse.event.check_failed',
  'mailbox.at_ceiling': 'adminAbuse.event.at_ceiling',
  'mailbox.paused_itself': 'adminAbuse.event.paused_itself',
  'mailbox.paused': 'adminAbuse.event.paused',
  'mailbox.resumed': 'adminAbuse.event.resumed',
  'mailbox.access_lost': 'adminAbuse.event.access_lost',
  'mailbox.reconnected': 'adminAbuse.event.reconnected',
  'mailbox.removed': 'adminAbuse.event.removed',
  'pause.started': 'adminAbuse.event.pause_started',
  'pause.ended': 'adminAbuse.event.pause_ended',
} as const;
const isTold = (event: string): event is keyof typeof eventWords => Object.hasOwn(eventWords, event);

export function Outbound({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const x = useDayAxis();
  const { width } = useTheme();
  const { by_day, ways_out, outbound } = detail;
  const all = routes.reduce((sum, { key }) => sum + outbound[key], 0);
  return (
    <Card
      title={t('adminAbuse.outbound.title')}
      level={2}
      note={t('adminAbuse.outbound.about', { count: by_day.length })}
      anchor="outbound"
    >
      <Stack>
        {all === 0 ? (
          <Empty icon="send" anchor="nothing-left">
            {t('adminAbuse.outbound.none')}
          </Empty>
        ) : (
          <Chart
            form={width === 'phone' ? 'words' : 'drawing'}
            label={routes
              .map(({ key }) =>
                t('adminAbuse.outbound.of', {
                  name: t(routeWords[key]),
                  n: format.number(outbound[key]),
                }),
              )
              .join(dot)}
            series={routes.map(({ key, tone }) => ({
              id: key,
              label: t(routeWords[key]),
              kind: 'bar' as const,
              tone,
              values: by_day.map((day) => ({
                x: Date.parse(`${day.day}T12:00:00Z`),
                y: day.outbound[key],
              })),
            }))}
            x={x}
            y={{ format: (value) => format.number(value), whole: true }}
            words={{ at: t('adminAbuse.day'), gap: t('gap.not_in_yet') }}
            none={{ says: t('gap.not_in_yet'), why: t('adminAbuse.outbound.none') }}
            survey={{ from: [{ source: t('adminAbuse.source.outbound') }] }}
          />
        )}
        <Table
          label={t('adminAbuse.outbound.ways')}
          rows={ways_out}
          keyOf={({ route }) => route}
          anchorOf={({ route }) => `way-${route}`}
          minWidth={560}
          columns={[
            {
              key: 'route',
              head: t('adminAbuse.outbound.ways'),
              share: 1.6,
              cell: ({ route }) => t(routeWords[route]),
            },
            {
              key: 'sent',
              head: t('adminAbuse.outbound.sent'),
              numeric: true,
              cell: ({ sent }) => format.number(sent),
            },
            {
              key: 'most',
              head: t('adminAbuse.outbound.most'),
              numeric: true,
              cell: ({ most_in_a_day }) => format.number(most_in_a_day),
            },
            {
              key: 'standing',
              head: t('adminAbuse.outbound.standing'),
              numeric: true,
              cell: ({ under_standing }) =>
                under_standing === null
                  ? t('adminAbuse.outbound.by_sequence')
                  : format.number(under_standing),
            },
            {
              key: 'networks',
              head: t('adminAbuse.outbound.where'),
              share: 2,
              cell: ({ networks }) =>
                networks.length === 0
                  ? t('adminAbuse.outbound.no_place')
                  : networks
                      .map(({ network, sent }) =>
                        t('adminAbuse.outbound.of', { name: network, n: format.number(sent) }),
                      )
                      .join(dot),
            },
          ]}
        />
      </Stack>
    </Card>
  );
}

export function Before({ detail }: { detail: Detail }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const { stopped_before_leaving: stopped, history, history_from, org_id } = detail;
  const most = Math.max(1, ...stopped.map(({ versions }) => versions));
  return (
    <Cols min={280}>
      <Card
        title={t('adminAbuse.before.title')}
        level={3}
        note={t('adminAbuse.before.about')}
        anchor="stopped-before"
      >
        {stopped.length === 0 ? (
          <Text tone="dim">{t('adminAbuse.before.none')}</Text>
        ) : (
          <Stack gap={8}>
            {stopped.map(({ check, versions }) => (
              <HBar
                key={check}
                label={checkWord(locale, check)}
                share={versions / most}
                value={format.number(versions)}
              />
            ))}
          </Stack>
        )}
      </Card>
      <Card
        title={t('adminAbuse.history.title')}
        level={3}
        note={t('adminAbuse.history.from', { at: format.date(history_from) })}
        anchor="history"
        footer={
          <Link href={go.to('AdminRecords', { part: 'audit', org: org_id })} size="small">
            {t('adminAbuse.audit')}
          </Link>
        }
      >
        {history.length === 0 ? (
          <Text tone="dim">{t('adminAbuse.history.none')}</Text>
        ) : (
          <Timeline
            label={t('adminAbuse.history.title')}
            items={history.map(({ at, event, mailbox }, place) => ({
              key: `${at} ${place}`,
              when: format.dateTime(at),
              title: isTold(event) ? t(eventWords[event]) : event,
              ...(mailbox === null
                ? {}
                : {
                    detail: (
                      <Text size="small" tone="dim">
                        {mailbox.label}
                      </Text>
                    ),
                  }),
            }))}
          />
        )}
      </Card>
    </Cols>
  );
}
