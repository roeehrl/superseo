/** Who asked, the run it came from, and the caps, dates and health of what it leaves from. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, RouteMark, TierMark } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Chip, Facts, HBar, Link, Mono, Note, Row, Stack, Text } from '@superseo/ui';
import { plusDays, weekdayOf } from '../../Calendar/parts/days.ts';
import type { Payload } from './payload.ts';
import type { Request } from './request.ts';

const { useRead, useGo } = screenHooks('ApprovalDetail');

const kinds = {
  person: 'approvalDetail.asked.person',
  person_agent: 'approvalDetail.asked.person_agent',
  platform_agent: 'approvalDetail.asked.platform_agent',
  job: 'approvalDetail.asked.job',
} as const satisfies Record<Request['asked']['kind'], string>;

export function WhoAsked({ request }: { request: Request }) {
  const { t, format } = useWords();
  const go = useGo();
  const products = useProducts();
  const { asked, author, author_kind, campaign, product, answer } = request;
  const { run_id } = asked;
  const run = useRead('run.get', run_id === null ? null : { run_id }, { events: ['run.*'] });
  const key =
    products.state === 'ready'
      ? products.data.items.find(({ id }) => id === request.product_id)?.key
      : undefined;
  return (
    <Card
      title={t('approvalDetail.asked.title')}
      actions={
        run_id === null ? undefined : (
          <Button
            label={t('approvalDetail.asked.work')}
            size="small"
            icon="pulse"
            anchor="show-work"
            {...go.way('RunDetail', { run: run_id })}
          />
        )
      }
    >
      <Stack gap={12}>
        {asked.by === null ? (
          <Text>{t(kinds[asked.kind])}</Text>
        ) : (
          <Row wrap gap={8}>
            <ActorName actor={asked.by} isAgent={asked.kind === 'platform_agent'} />
            <Text size="small" tone="faint">
              {t(kinds[asked.kind])}
            </Text>
          </Row>
        )}
        <Reading read={run}>
          {(data) => (
            <Stack gap={4}>
              {data.what === null ? null : <Text size="small">{data.what}</Text>}
              <Mono size="tiny" tone="faint">
                {t('approvalDetail.asked.run', {
                  agent: data.agent_name,
                  time: format.duration(data.active_ms, 'short'),
                  cost: format.money(data.cost_with_subagents_micros),
                })}
              </Mono>
              {data.subagents.length === 0 ? null : (
                <Text size="small" tone="dim">
                  {t('approvalDetail.asked.with', { count: data.subagents.length })}
                </Text>
              )}
            </Stack>
          )}
        </Reading>
        <Facts
          termWidth={104}
          items={[
            { key: 'at', term: t('approvalDetail.asked.at'), value: format.dateTime(asked.at) },
            ...(author === null || author_kind === null
              ? []
              : [
                  {
                    key: 'author',
                    term: t('approvalDetail.asked.author'),
                    value: <ActorName actor={author} isAgent={author_kind === 'platform_agent'} />,
                  },
                ]),
            ...(product === null
              ? []
              : [{ key: 'product', term: t('approvalDetail.asked.product'), value: product.name }]),
            ...(campaign === null
              ? []
              : [
                  {
                    key: 'campaign',
                    term: t('approvalDetail.asked.campaign'),
                    value:
                      key === undefined ? (
                        campaign.name
                      ) : (
                        <Link href={go.to('Campaign', { product: key, campaign: campaign.id })}>
                          {campaign.name}
                        </Link>
                      ),
                  },
                ]),
            {
              key: 'answer',
              term: t('approvalDetail.asked.answer'),
              value: <Mono size="small">{answer.status}</Mono>,
            },
          ]}
        />
      </Stack>
    </Card>
  );
}

const weekdays = [1, 2, 3, 4, 5, 6, 7] as const;
/** Monday 4 January 2027 is the first of a week, so that a day of the week has its word from the locale. */
const monday = '2027-01-04';

function useHours() {
  const { t, format, locale } = useWords();
  return ({ days, from, to }: { days: readonly number[]; from: string; to: string }) =>
    days.length === weekdays.length
      ? t('approvalDetail.leaves.every_day', { from, to })
      : t('approvalDetail.leaves.hours', {
          from,
          to,
          days: format.list(days.map((one) => weekdayOf(plusDays(monday, one - 1), locale))),
        });
}

/** The caps and dates that are part of the payload, and the pace of the place. */
export function CapsAndDates({ request, payload }: { request: Request; payload: Payload }) {
  const { t, format } = useWords();
  const hours = useHours();
  const { route, text_tier, place, after_yes, leaves_at, use_by } = request;
  const facts = [
    ...(place === null ? [] : [{ key: 'place', term: t('approvalDetail.leaves.place'), value: place.name }]),
    ...(route === null
      ? []
      : [{ key: 'route', term: t('approvalDetail.leaves.route'), value: <RouteMark route={route} /> }]),
    ...(text_tier === null
      ? []
      : [{ key: 'tier', term: t('approvalDetail.leaves.tier'), value: <TierMark tier={text_tier} /> }]),
    ...(payload.kind === 'sequence'
      ? [
          {
            key: 'a_day',
            term: t('approvalDetail.leaves.a_day'),
            value: t('approvalDetail.leaves.a_day_most', { count: payload.cap_per_day }),
          },
          ...(payload.not_before === null
            ? []
            : [
                {
                  key: 'not_before',
                  term: t('approvalDetail.leaves.not_before'),
                  value: format.date(payload.not_before),
                },
              ]),
          {
            key: 'not_after',
            term: t('approvalDetail.leaves.not_after'),
            value: format.date(payload.not_after),
          },
          {
            key: 'hours',
            term: t('approvalDetail.leaves.when'),
            value: hours(payload.sending_hours),
          },
        ]
      : []),
    ...(after_yes === null
      ? []
      : [
          {
            key: 'leaves',
            term: t('approvalDetail.leaves.leaves'),
            value: format.dateTime(after_yes.leaves_at),
          },
        ]),
    ...(leaves_at === null
      ? []
      : [{ key: 'leaves_at', term: t('approvalDetail.leaves.leaves'), value: format.dateTime(leaves_at) }]),
    ...(use_by === null
      ? []
      : [{ key: 'use_by', term: t('approvalDetail.leaves.use_by'), value: format.dateTime(use_by) }]),
  ];
  if (facts.length === 0) return null;
  return (
    <Card title={t('approvalDetail.leaves.title')}>
      <Facts items={facts} termWidth={104} />
    </Card>
  );
}

const health = { good: 'fair', warning: 'watch', stopped: 'foul' } as const;
const healthWords = {
  good: 'approvalDetail.mailbox.good',
  warning: 'approvalDetail.mailbox.warning',
  stopped: 'approvalDetail.mailbox.stopped',
} as const satisfies Record<keyof typeof health, string>;

export function MailboxHealth({ id, isPending }: { id: string; isPending: boolean }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const read = useRead('outreach.mailbox_get', { mailbox_id: id }, { events: ['mailbox.*'] });
  return (
    <Card
      title={t('approvalDetail.mailbox.title')}
      footer={
        <Link size="small" href={go.to('Mailboxes', { mailbox: id })}>
          {t('screen.Mailboxes')}
        </Link>
      }
    >
      <Reading read={read}>
        {({ address, state, health: is, cap, today, last_28_days, resume, checks }) => (
          <Stack gap={12}>
            <Row wrap gap={8} justify="spread">
              <Mono weight={600}>{address}</Mono>
              <Chip state={health[is.level]}>{t(healthWords[is.level])}</Chip>
            </Row>
            <HBar
              label={t('approvalDetail.mailbox.today')}
              share={cap.today === 0 ? 0 : Math.min(1, today.planned / cap.today)}
              value={t('approvalDetail.mailbox.of', {
                planned: format.number(today.planned),
                cap: format.number(cap.today),
              })}
            />
            <Text size="small" tone="dim">
              {t('approvalDetail.mailbox.last', {
                sent: format.number(last_28_days.sent),
                bounces: format.number(last_28_days.hard_bounces),
                complaints: format.number(last_28_days.complaints),
              })}
            </Text>
            <Text size="small" tone="dim">
              {t('approvalDetail.mailbox.ceiling', { count: cap.ceiling })}
            </Text>
            {checks.length === 0 ? null : (
              <Text size="small" tone="dim">
                {t('approvalDetail.mailbox.checks', {
                  passed: format.number(checks.filter(({ result }) => result === 'passed').length),
                  of: format.number(checks.length),
                })}
              </Text>
            )}
            {checks.flatMap(({ check, problem }) =>
              problem === null
                ? []
                : [
                    <Text key={check} size="small" tone="watch">
                      {problem}
                    </Text>,
                  ],
            )}
            {is.causes.map((cause) => (
              <Text key={cause} size="small" tone="dim">
                {cause}
              </Text>
            ))}
            {resume === null && state === 'sending' ? null : (
              <Note
                state="watch"
                title={t('approvalDetail.mailbox.state', { state: stateWord(locale, 'mailboxes', state) })}
                anchor="send-waits"
              >
                {isPending ? <Text size="small">{t('approvalDetail.leaves.waits')}</Text> : null}
              </Note>
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

export function AccountHealth({ id, isPending }: { id: string; isPending: boolean }) {
  const { t, format, locale } = useWords();
  const read = useRead(
    'account.get',
    { account_id: id },
    { events: ['connection.*', 'placement.*', 'pause.*'] },
  );
  return (
    <Card title={t('approvalDetail.account.title')}>
      <Reading read={read}>
        {({ handle, standing, standing_reason, stopped, paused, promotional_share, promotional_limit }) => (
          <Stack gap={12}>
            <Row wrap gap={8} justify="spread">
              <Mono weight={600}>{handle}</Mono>
              <Text size="small">{stateWord(locale, 'accounts', standing)}</Text>
            </Row>
            {standing_reason === null ? null : (
              <Text size="small" tone="dim">
                {standing_reason}
              </Text>
            )}
            {promotional_share === null ? null : (
              <Stack gap={8} padY={4}>
                <HBar
                  label={t('approvalDetail.account.share')}
                  share={promotional_share}
                  value={t('approvalDetail.account.share_of', {
                    share: format.percent(promotional_share),
                    most: format.percent(promotional_limit.percent / 100),
                  })}
                  state={promotional_limit.is_over ? 'foul' : 'fair'}
                />
              </Stack>
            )}
            {stopped === null && paused === null ? null : (
              <Note
                state="watch"
                title={t(
                  stopped === null ? 'approvalDetail.account.paused' : 'approvalDetail.account.stopped',
                )}
                anchor="send-waits"
              >
                {isPending ? <Text size="small">{t('approvalDetail.leaves.waits')}</Text> : null}
              </Note>
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
