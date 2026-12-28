/** What it is, and why it waits. Chapter 18b section 6.2. */
import { localeEntry } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { HeldForYou, RecordLink, RouteMark, TierMark } from '@superseo/screens/records';
import { Card, Col, Facts, Mono, Text } from '@superseo/ui';
import type { Payload } from '../../../daily/ApprovalDetail/parts/payload.ts';
import { noonOf, type Request, separator } from './request.ts';

const actions = {
  post: 'phoneApproval.kind.post',
  reply: 'phoneApproval.kind.reply',
  review_reply: 'phoneApproval.kind.review_reply',
  listing_change: 'phoneApproval.kind.listing_change',
  directory_form: 'phoneApproval.kind.directory_form',
  pull_request: 'phoneApproval.kind.pull_request',
} as const;
const operations = {
  'thread.reply_send': 'phoneApproval.kind.answer',
  'outreach.note_send': 'phoneApproval.kind.note',
  'outreach.sequence_start': 'phoneApproval.kind.sequence',
  'billing.plan_change': 'phoneApproval.kind.plan',
  'billing.cancel': 'phoneApproval.kind.plan_end',
  'org.data_delete': 'phoneApproval.kind.deletion',
  'org.delete': 'phoneApproval.kind.deletion',
  'sample.set_release': 'phoneApproval.kind.prompts',
  'store.experiment_start': 'phoneApproval.kind.experiment_start',
  'store.experiment_stop': 'phoneApproval.kind.experiment_stop',
} as const;
const isKey = <Table extends object>(table: Table, key: unknown): key is keyof Table =>
  typeof key === 'string' && Object.hasOwn(table, key);

/** The kind of release in words. One that has none is named by its operation, and never left out. */
function KindOf({ request }: { request: Request }) {
  const { t } = useWords();
  const { operation, payload } = request;
  if (isKey(operations, operation)) return <Text>{t(operations[operation])}</Text>;
  if (operation === 'approval.request' && isKey(actions, payload.action))
    return <Text>{t(actions[payload.action])}</Text>;
  return <Mono size="small">{operation}</Mono>;
}

export function About({ request, payload }: { request: Request; payload: Payload }) {
  const { t, format, locale } = useWords();
  const weekdayFormat = new Intl.DateTimeFormat(localeEntry(locale).intl, {
    timeZone: 'UTC',
    weekday: 'short',
  });
  const { route, account, mailbox, place, text_tier, asked, expires_at, leaves_at, use_by, state } = request;
  const from = mailbox?.address ?? (account === null ? null : account.label || account.handle);
  const sequence = payload.kind === 'sequence' ? payload : null;
  const isPending = state === 'pending';
  return (
    <Card label={t('phoneApproval.about')} anchor="about">
      <Facts
        termWidth={96}
        items={[
          { key: 'kind', term: t('phoneApproval.about.kind'), value: <KindOf request={request} /> },
          ...(route === null
            ? []
            : [{ key: 'route', term: t('phoneApproval.about.route'), value: <RouteMark route={route} /> }]),
          ...(place === null
            ? []
            : [{ key: 'place', term: t('phoneApproval.about.place'), value: place.name }]),
          ...(from === null
            ? []
            : [
                {
                  key: 'from',
                  term: t('phoneApproval.about.from'),
                  value: <Mono size="small">{from}</Mono>,
                },
              ]),
          ...(text_tier === null
            ? []
            : [{ key: 'tier', term: t('phoneApproval.about.tier'), value: <TierMark tier={text_tier} /> }]),
          ...(sequence === null
            ? []
            : [
                {
                  key: 'caps',
                  term: t('phoneApproval.about.caps'),
                  value: t('phoneApproval.about.a_day', { count: sequence.cap_per_day }),
                },
                ...(sequence.not_before === null
                  ? []
                  : [
                      {
                        key: 'not_before',
                        term: t('phoneApproval.about.not_before'),
                        value: format.date(sequence.not_before),
                      },
                    ]),
                {
                  key: 'not_after',
                  term: t('phoneApproval.about.not_after'),
                  value: format.date(sequence.not_after),
                },
                {
                  key: 'hours',
                  term: t('phoneApproval.about.hours'),
                  value: [
                    t('phoneApproval.about.hours_of', {
                      from: sequence.sending_hours.from,
                      to: sequence.sending_hours.to,
                    }),
                    format.list(
                      sequence.sending_hours.days.map((day) => weekdayFormat.format(new Date(weekday(day)))),
                    ),
                  ].join(separator),
                },
              ]),
          { key: 'asked', term: t('phoneApproval.about.asked'), value: format.dateTime(asked.at) },
          ...(leaves_at === null
            ? []
            : [{ key: 'leaves', term: t('phoneApproval.about.leaves'), value: format.dateTime(leaves_at) }]),
          ...(use_by === null
            ? []
            : [{ key: 'use_by', term: t('phoneApproval.about.use_by'), value: format.dateTime(use_by) }]),
          ...(expires_at === null || !isPending
            ? []
            : [
                {
                  key: 'expires',
                  term: t('phoneApproval.about.expires'),
                  value: format.dateTime(expires_at),
                },
              ]),
        ]}
      />
    </Card>
  );
}

/** Monday 4 January 2027 begins a week, so the formatter has a word for each day of one. */
const weekday = (day: number): string => noonOf(`2027-01-${String(day + 3).padStart(2, '0')}`);

/** The one sentence, and the standing approval that had it in its scope and held it back. */
export function Why({ request }: { request: Request }) {
  const { t } = useWords();
  const { waits, asked, second_reader } = request;
  if (waits === null) return null;
  const { held_under: held } = waits;
  return (
    <Card title={t('phoneApproval.why.title')} level={2} anchor="why" edge="magenta">
      <Col gap={8}>
        {held === null ? <Text>{waits.says}</Text> : <HeldForYou why={waits.says} />}
        {held === null ? null : (
          <Col gap={2}>
            <Text size="small" tone="dim">
              {t('phoneApproval.why.held_under')}
            </Text>
            <RecordLink kind="standing_approvals" id={held.id}>
              {held.sentence}
            </RecordLink>
          </Col>
        )}
        {waits.because === 'second_reader' && second_reader?.reason != null ? (
          <Text size="small" tone="dim">
            {second_reader.reason}
          </Text>
        ) : null}
        {asked.note === null ? null : (
          <Col gap={2}>
            <Text size="small" tone="faint">
              {t('phoneApproval.asked.their_words')}
            </Text>
            <Text size="small">{asked.note}</Text>
          </Col>
        )}
      </Col>
    </Card>
  );
}
