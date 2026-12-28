/** 1. Every item that left by itself, three of them whole, and what was held for a person instead. */

import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Act, OutsideTexts } from '@superseo/screens/data';
import type { DataOf, InputOf } from '@superseo/screens/define';
import { screenHooks, useWords } from '@superseo/screens/define';
import { HeldForYou, Outside, RouteMark, WentOutByItself } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Facts,
  Link,
  List,
  ListRow,
  MainAside,
  Row,
  SectionHead,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { WeekChart } from './chart.tsx';
import { type Item, type Opened, ProductName, refresh, slash, useSome, type Week } from './week.tsx';

const { useRead, useAct, useGo } = screenHooks('WeeklyReview');

type Pause = Act<unknown, InputOf<'main', 'standing.pause'>>;
type Answered = NonNullable<Opened['answers']>;
type StandingStatus = 'working' | 'paused' | 'other';

const isRoute = (route: string | null): route is 'api' | 'browser' | 'pull_request' =>
  route === 'api' || route === 'browser' || route === 'pull_request';

const outsideOf = (outside: OutsideTexts, source: string | null) =>
  source === null ? undefined : (outside.find((entry) => entry.source === source) ?? undefined);

const standingStatusOf = (week: Week, id: string): StandingStatus => {
  if (week.standing.working.some((one) => one.id === id)) return 'working';
  if (week.standing.paused.some((one) => one.id === id)) return 'paused';
  return 'other';
};

function PauseIt({ item, week, pause }: { item: Item; week: Week; pause: Pause }) {
  const { t } = useWords();
  const go = useGo();
  if (item.standing_approval === null) return null;
  const status = standingStatusOf(week, item.standing_approval.id);
  if (status !== 'working')
    return (
      <Row wrap gap={8}>
        <Text size="small" tone="dim">
          {t(status === 'paused' ? 'weeklyReview.out.paused_already' : 'weeklyReview.out.over_already')}
        </Text>
        <Link href={go.to('StandingApprovalDetail', { standing: item.standing_approval.id })}>
          {t('weeklyReview.out.see_standing')}
        </Link>
      </Row>
    );
  return (
    <Col gap={4}>
      <Text size="small" tone="dim">
        {t('weeklyReview.out.pause_about')}
      </Text>
      <ActButton
        act={pause}
        input={{ standing_approval_id: item.standing_approval.id }}
        label={t('weeklyReview.out.pause')}
        name={t('weeklyReview.out.pause_name', { name: item.title })}
        icon="pause"
        size="small"
        anchor={`pause-${item.approval_id}`}
        elsewhere
      />
    </Col>
  );
}

const placementRemovalKey = /placement:[0-9a-f-]+(?::removal)?/gi;

function Removed({
  removed,
  outside,
  anchor,
}: {
  removed: NonNullable<NonNullable<Item['placement']>['removed']>;
  outside: OutsideTexts;
  anchor?: string;
}) {
  const { t, format } = useWords();
  const at = format.dateTime(removed.at);
  const rawNote = outsideOf(outside, removed.source);
  const note =
    rawNote === undefined
      ? undefined
      : {
          ...rawNote,
          source: placementRemovalKey.test(rawNote.source) ? '' : rawNote.source,
        };
  return (
    <Col gap={4}>
      <Text tone="foul" weight={600}>
        {t('weeklyReview.out.removed', { at })}
      </Text>
      {removed.by_whom === null ? null : (
        <Text size="small" tone="dim">
          {removed.by_whom}
        </Text>
      )}
      {note === undefined ? null : <Outside text={note} {...(anchor === undefined ? {} : { anchor })} />}
    </Col>
  );
}

function AnswersBlock({ answers, outside }: { answers: Answered; outside: OutsideTexts }) {
  const { t } = useWords();
  const note = outsideOf(outside, answers.source);
  const heading =
    answers.what === 'review'
      ? t('weeklyReview.out.answers_review')
      : answers.what === 'mail'
        ? t('weeklyReview.out.answers_mail')
        : t('weeklyReview.out.answers_post');
  const meta = [
    ...(answers.stars === null ? [] : [t('weeklyReview.out.answers_stars', { count: answers.stars })]),
    ...(answers.app_version === null
      ? []
      : [t('weeklyReview.out.answers_version', { version: answers.app_version })]),
  ];
  return (
    <Col gap={4}>
      <Text size="small" weight={600}>
        {heading}
      </Text>
      {meta.length === 0 ? null : (
        <Text size="small" tone="dim">
          {meta.join(slash)}
        </Text>
      )}
      {note === undefined ? null : <Outside text={note} />}
      {answers.url === null ? null : <Link href={answers.url}>{t('weeklyReview.out.open_post')}</Link>}
    </Col>
  );
}

function BodyAndFields({
  body,
  fields,
  subject,
}: {
  body: string | null;
  fields: Record<string, unknown> | null;
  subject: string | null;
}) {
  const { t } = useWords();
  const entries = Object.entries(fields ?? {}).flatMap(([key, value]) =>
    typeof value === 'string' && value !== '' ? [{ key, term: key.replaceAll('_', ' '), value }] : [],
  );
  return (
    <>
      {subject === null ? null : <Text weight={600}>{t('weeklyReview.out.subject', { subject })}</Text>}
      {body === null ? null : <Text selectable>{body}</Text>}
      {entries.length === 0 ? null : <Facts items={entries} />}
      {body === null && entries.length === 0 ? <Text tone="dim">{t('weeklyReview.out.no_text')}</Text> : null}
    </>
  );
}

type Released = DataOf<'main', 'standing.release_list'>['items'][number];

function ReleasedBody({ one, outside }: { one: Released; outside: OutsideTexts }) {
  const { t, format } = useWords();
  const passed = one.check_results.filter(({ stands }) => stands === 'pass').length;
  const checks = {
    passed: format.number(passed),
    of: format.number(one.check_results.length),
  };
  const removalNote = outsideOf(outside, one.removal_source);
  return (
    <Col gap={8}>
      {one.answers === null ? null : <AnswersBlock answers={one.answers} outside={outside} />}
      <BodyAndFields
        body={
          one.body ??
          (one.text === null
            ? null
            : `${one.text.start}${one.text.length > one.text.start.length ? '…' : ''}`)
        }
        fields={one.fields}
        subject={one.subject}
      />
      {one.text === null ? null : (
        <Text size="small" tone="dim">
          {t('weeklyReview.out.length', { count: one.text.length })}
        </Text>
      )}
      {one.check_results.length === 0 ? null : (
        <Row wrap>
          <Chip state={passed === one.check_results.length ? 'fair' : 'foul'}>
            {one.second_reader?.said === 'agreed'
              ? t('weeklyReview.out.checks', checks)
              : t('weeklyReview.out.checks_only', checks)}
          </Chip>
        </Row>
      )}
      {one.placement?.last_checked_at === undefined || one.placement.last_checked_at === null ? null : (
        <Text size="small">
          {t('weeklyReview.out.checked', { at: format.dateTime(one.placement.last_checked_at) })}
        </Text>
      )}
      {removalNote === undefined ? null : <Outside text={removalNote} />}
    </Col>
  );
}

/** What the record of the release says of one item, read when a person opens it. */
function More({ item, week, pause }: { item: Item; week: Week; pause: Pause }) {
  const { t } = useWords();
  const go = useGo();
  const read = useRead(
    'standing.release_list',
    { approval_id: item.approval_id, state: 'left' },
    { events: ['placement.*'] },
  );
  return (
    <Stack gap={12}>
      <Reading read={read}>
        {({ items }) => {
          const one = items.find(({ id }) => id === item.approval_id);
          if (one === undefined) return <Text tone="dim">{t('weeklyReview.out.gone')}</Text>;
          return <ReleasedBody one={one} outside={read.outside} />;
        }}
      </Reading>
      {item.standing_approval === null ? null : (
        <WentOutByItself
          standing={{ id: item.standing_approval.id, name: item.standing_approval.sentence }}
        />
      )}
      {item.placement === null ? null : (
        <Link href={go.to('Placements', { placement: item.placement.id })}>
          {t('weeklyReview.out.placement')}
        </Link>
      )}
      <PauseIt item={item} week={week} pause={pause} />
    </Stack>
  );
}

function Left({
  item,
  week,
  outside,
  pause,
  last,
}: {
  item: Item;
  week: Week;
  outside: OutsideTexts;
  pause: Pause;
  last: boolean;
}) {
  const { t, format } = useWords();
  const [isOpen, setOpen] = useState(false);
  const { placement, place, route, standing_approval: standing } = item;
  const words = [
    ...(place === null ? [] : [place.name]),
    ...(placement === null || placement.removed !== null
      ? []
      : [
          placement.seen_live_at === null
            ? t('weeklyReview.out.not_seen')
            : t('weeklyReview.out.seen', { at: format.dateTime(placement.seen_live_at) }),
        ]),
    ...(item.answered === 0 ? [] : [t('weeklyReview.out.answered', { count: item.answered })]),
  ];
  return (
    <ListRow
      title={item.title}
      anchor={`release-${item.approval_id}`}
      top
      last={last}
      lead={
        <Text size="small" tone="dim">
          {format.dateTime(item.left_at)}
        </Text>
      }
      meta={
        <Row wrap gap={8}>
          <ProductName id={item.product_id} />
          {isRoute(route) ? <RouteMark route={route} /> : null}
          <Text size="small" tone="dim">
            {words.join(slash)}
          </Text>
        </Row>
      }
      trail={
        standing === null ? null : (
          <Button
            label={isOpen ? t('weeklyReview.out.shut') : t('weeklyReview.out.open')}
            name={
              isOpen
                ? t('weeklyReview.out.shut_name', { name: item.title })
                : t('weeklyReview.out.open_name', { name: item.title })
            }
            size="small"
            kind="ghost"
            expanded={isOpen}
            anchor={`open-${item.approval_id}`}
            onPress={() => setOpen(!isOpen)}
          />
        )
      }
    >
      {placement === null || placement.removed === null ? null : (
        <Removed removed={placement.removed} outside={outside} anchor={`removed-${item.approval_id}`} />
      )}
      {isOpen && standing !== null ? <More item={item} week={week} pause={pause} /> : null}
    </ListRow>
  );
}

const whyWords = {
  most_answered: 'weeklyReview.out.why.most_answered',
  removed: 'weeklyReview.out.why.removed',
  drawn: 'weeklyReview.out.why.drawn',
} as const satisfies Record<Opened['why'], string>;
const readerWords = {
  agreed: 'weeklyReview.out.reader.agreed',
  disagreed: 'weeklyReview.out.reader.disagreed',
  not_run: 'weeklyReview.out.reader.not_run',
} as const satisfies Record<NonNullable<Opened['second_reader']>['said'], string>;

function Whole({
  item,
  week,
  outside,
  pause,
}: {
  item: Opened;
  week: Week;
  outside: OutsideTexts;
  pause: Pause;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { checks, second_reader: reader, placement, body, fields, subject, answers } = item;
  const agreed = reader?.said === 'agreed';
  return (
    <Card
      title={item.title}
      anchor={`opened-${item.approval_id}`}
      edge={item.why === 'removed' ? 'foul' : 'line'}
      actions={<Chip state={item.why === 'removed' ? 'foul' : 'plain'}>{t(whyWords[item.why])}</Chip>}
    >
      <Stack gap={12}>
        {answers === null ? null : <AnswersBlock answers={answers} outside={outside} />}
        <BodyAndFields body={body} fields={fields} subject={subject} />
        <Text size="small" tone="dim">
          {[
            ...(item.place === null ? [] : [item.place.name]),
            t('weeklyReview.out.left', { at: format.dateTime(item.left_at) }),
            ...(item.answered === 0 ? [] : [t('weeklyReview.out.answered', { count: item.answered })]),
            ...(item.tagged_visits !== undefined && item.tagged_visits > 0
              ? [t('weeklyReview.out.tagged_visits', { count: item.tagged_visits })]
              : []),
            ...(item.mechanism_checks !== undefined && item.mechanism_checks.length > 0
              ? [
                  t('weeklyReview.out.mechanism_checks', {
                    checks: item.mechanism_checks.map((check) => `${check.kind}: ${check.state}`).join(', '),
                  }),
                ]
              : []),
          ].join(slash)}
        </Text>
        <Row wrap>
          {checks === null ? null : (
            <Chip state={checks.passed === checks.of ? 'fair' : 'foul'}>
              {t(agreed ? 'weeklyReview.out.checks' : 'weeklyReview.out.checks_only', {
                passed: format.number(checks.passed),
                of: format.number(checks.of),
              })}
            </Chip>
          )}
          {reader === null || (agreed && checks !== null) ? null : (
            <Chip state={agreed ? 'fair' : 'foul'}>{t(readerWords[reader.said])}</Chip>
          )}
        </Row>
        {reader === null || reader.reason === null ? null : (
          <Text size="small" tone="dim">
            {reader.reason}
          </Text>
        )}
        {placement === null || placement.removed === null ? null : (
          <Removed removed={placement.removed} outside={outside} />
        )}
        <Row wrap>
          {placement === null ? null : (
            <Link href={go.to('Placements', { placement: placement.id })}>
              {t('weeklyReview.out.placement')}
            </Link>
          )}
          {item.answers_url === null ? null : (
            <Link href={item.answers_url}>{t('weeklyReview.out.answers')}</Link>
          )}
        </Row>
        <PauseIt item={item} week={week} pause={pause} />
      </Stack>
    </Card>
  );
}

function Held({ held }: { held: Week['held'] }) {
  const { t, format } = useWords();
  const go = useGo();
  const { shown, more } = useSome(held, 6);
  return (
    <Card
      title={t('weeklyReview.held.title')}
      body={held.length === 0 ? 'normal' : 'flush'}
      anchor="held"
      actions={
        held.length === 0 ? null : <Link href={go.to('Approvals')}>{t('weeklyReview.held.open')}</Link>
      }
    >
      {held.length === 0 ? (
        <Text tone="dim">{t('weeklyReview.held.none')}</Text>
      ) : (
        <Stack gap={8}>
          <Row pad={16}>
            <Text>{t('weeklyReview.held.about', { count: held.length })}</Text>
          </Row>
          <List label={t('weeklyReview.held.title')}>
            {shown.map(({ approval, still_waits }, at) => (
              <ListRow
                key={approval.id}
                title={approval.title}
                anchor={`held-${approval.id}`}
                last={at === shown.length - 1}
                top
                lead={
                  <Text size="small" tone="dim">
                    {format.dateTime(approval.created_at)}
                  </Text>
                }
                trail={
                  <Chip state={still_waits ? 'magenta' : 'plain'}>
                    {t(still_waits ? 'weeklyReview.held.waits' : 'weeklyReview.held.answered')}
                  </Chip>
                }
              >
                {approval.waits === null ? null : <HeldForYou why={approval.waits.says} />}
              </ListRow>
            ))}
          </List>
          {more}
        </Stack>
      )}
    </Card>
  );
}

export function WentOut({ week, outside }: { week: Week; outside: OutsideTexts }) {
  const { t } = useWords();
  const go = useGo();
  const pause = useAct('standing.pause', { refresh });
  const { items, opened, why_none } = week.went_out;
  const { shown, more } = useSome(items, 20);
  return (
    <Stack gap={12} anchor="went-out" label={t('weeklyReview.out.title')}>
      <SectionHead
        title={t('weeklyReview.out.title')}
        index="01"
        actions={
          <Link href={go.to('Placements', { window: `${week.week}..${week.ends_on}` })} anchor="all-of-it">
            {t('weeklyReview.out.all')}
          </Link>
        }
      />
      <ActAnswer act={pause} label={t('weeklyReview.out.pause')} done={t('weeklyReview.out.paused')} />
      <WeekChart week={week} />
      {items.length === 0 ? (
        <Card label={t('weeklyReview.out.title')}>
          <Empty
            icon="send"
            action={
              week.standing.proposed.length === 0 ? undefined : (
                <Button
                  label={t('weeklyReview.out.proposed')}
                  href={go.to('StandingApprovals', { state: 'proposed' })}
                />
              )
            }
          >
            {why_none ?? t('weeklyReview.out.none')}
          </Empty>
        </Card>
      ) : (
        <MainAside
          width="wide"
          aside={
            opened.length === 0 ? null : (
              <>
                <SectionHead title={t('weeklyReview.out.opened', { count: opened.length })} level={3} />
                {opened.map((item) => (
                  <Whole key={item.approval_id} item={item} week={week} outside={outside} pause={pause} />
                ))}
              </>
            )
          }
        >
          <Card title={t('weeklyReview.out.count', { count: items.length })} body="flush">
            <List label={t('weeklyReview.out.title')}>
              {shown.map((item, at) => (
                <Left
                  key={item.approval_id}
                  item={item}
                  week={week}
                  outside={outside}
                  pause={pause}
                  last={at === shown.length - 1}
                />
              ))}
            </List>
            {more}
          </Card>
          <Held held={week.held} />
        </MainAside>
      )}
      {items.length === 0 ? <Held held={week.held} /> : null}
    </Stack>
  );
}
