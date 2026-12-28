/** How an organization runs alone, as dates and counts. Never a scope's words, an example draft or what left (28 §2). */
import { stateWord } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { MissingNumber } from '@superseo/screens/records';
import { Card, Col, Cols, Facts, HBar, Kpis, Stack, Table, Text } from '@superseo/ui';
import { type Detail, dot } from './customer.ts';

type Alone = Detail['running_alone'];
type Standing = Alone['standing_approvals'];

const kindWords = {
  post_api: 'adminCustomers.kind.post_api',
  reply_api: 'adminCustomers.kind.reply_api',
  review_reply: 'adminCustomers.kind.review_reply',
  email_first: 'adminCustomers.kind.email_first',
  email_answer: 'adminCustomers.kind.email_answer',
  listing_change: 'adminCustomers.kind.listing_change',
  directory_form: 'adminCustomers.kind.directory_form',
  browser_post: 'adminCustomers.kind.browser_post',
} as const satisfies Record<Standing['by_kind'][number]['kind'], string>;

const tripWords = {
  removed: 'adminCustomers.trip.removed',
  account_warning: 'adminCustomers.trip.account_warning',
  complaint: 'adminCustomers.trip.complaint',
  mail_health: 'adminCustomers.trip.mail_health',
  sent_back: 'adminCustomers.trip.sent_back',
  fact_changed: 'adminCustomers.trip.fact_changed',
  rule_changed: 'adminCustomers.trip.rule_changed',
  budget: 'adminCustomers.trip.budget',
} as const satisfies Record<Standing['paused_themselves'][number]['trip'], string>;

export function RunningAlone({ alone }: { alone: Alone }) {
  const { t, format, locale } = useWords();
  const { until, first_stop_at, days, standing_approvals: standing } = alone;
  const span = t('adminCustomers.alone.days', { count: days });
  const all = standing.by_state.reduce((sum, { count }) => sum + count, 0);
  return (
    <Card
      title={t('adminCustomers.alone.title')}
      level={2}
      note={t('adminCustomers.alone.about')}
      anchor="running-alone"
    >
      <Stack>
        <Facts
          items={[
            {
              key: 'until',
              term: t('adminCustomers.alone.until'),
              value:
                until === null ? (
                  <MissingNumber gone={{ gap: 'not_in_yet', why: t('adminCustomers.alone.no_until') }} />
                ) : (
                  format.dateTime(until)
                ),
              anchor: 'runs-alone-until',
            },
            ...(first_stop_at === null
              ? []
              : [
                  {
                    key: 'first',
                    term: t('adminCustomers.alone.first'),
                    value: format.dateTime(first_stop_at),
                  },
                ]),
          ]}
        />
        <Kpis
          items={[
            {
              key: 'released',
              label: t('adminCustomers.alone.released'),
              value: format.number(alone.released_standing),
              source: span,
              anchor: 'released-standing',
            },
            {
              key: 'held',
              label: t('adminCustomers.alone.held'),
              value: format.number(alone.held_for_person),
              source: span,
              anchor: 'held-for-person',
            },
            {
              key: 'decided',
              label: t('adminCustomers.alone.decided'),
              value: format.number(alone.decided_by_default),
              source: [
                t('adminCustomers.alone.undone', { count: alone.decided_by_default_undone }),
                span,
              ].join(dot),
              anchor: 'decided-by-default',
            },
          ]}
        />
        <Cols min={280}>
          <Col gap={8}>
            <Text weight={600}>{t('adminCustomers.alone.by_state')}</Text>
            {all === 0 ? (
              <Text tone="dim">{t('adminCustomers.alone.none')}</Text>
            ) : (
              standing.by_state.map(({ state, count }) => (
                <HBar
                  key={state}
                  label={stateWord(locale, 'standing_approvals', state)}
                  share={count / all}
                  value={format.number(count)}
                />
              ))
            )}
          </Col>
          <Col gap={8}>
            <Text weight={600}>{t('adminCustomers.alone.paused_themselves', { count: days })}</Text>
            {standing.paused_themselves.length === 0 ? (
              <Text tone="dim">{t('adminCustomers.alone.none_paused')}</Text>
            ) : (
              standing.paused_themselves.map(({ trip, count }) => (
                <Text key={trip} size="control">
                  {t('adminCustomers.alone.trip', { why: t(tripWords[trip]), n: format.number(count) })}
                </Text>
              ))
            )}
          </Col>
        </Cols>
        {standing.by_kind.length === 0 ? null : (
          <Table
            label={t('adminCustomers.alone.by_kind')}
            rows={standing.by_kind}
            keyOf={({ kind }) => kind}
            anchorOf={({ kind }) => `standing-${kind}`}
            columns={[
              {
                key: 'kind',
                head: t('adminCustomers.alone.by_kind'),
                share: 3,
                cell: ({ kind }) => t(kindWords[kind]),
              },
              {
                key: 'active',
                head: stateWord(locale, 'standing_approvals', 'active'),
                numeric: true,
                cell: ({ active }) => format.number(active),
              },
              {
                key: 'paused',
                head: stateWord(locale, 'standing_approvals', 'paused'),
                numeric: true,
                cell: ({ paused }) => format.number(paused),
              },
            ]}
          />
        )}
      </Stack>
    </Card>
  );
}
