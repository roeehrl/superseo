/** 1. Every item that left by itself, three of them whole, and what was held for a person instead. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { HeldForYou, RouteMark, WentOutByItself } from '@superseo/screens/records';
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
  Voice,
} from '@superseo/ui';
import { useState } from 'react';
import { WeekChart } from './chart.tsx';
import { type Item, type Opened, ProductName, refresh, slash, useSome, type Week } from './week.tsx';

const { useRead, useAct, useGo } = screenHooks('WeeklyReview');

type Pause = Act<unknown, InputOf<'main', 'standing.pause'>>;

const isRoute = (route: string | null): route is 'api' | 'browser' | 'pull_request' =>
  route === 'api' || route === 'browser' || route === 'pull_request';

function PauseIt({ item, pause }: { item: Item; pause: Pause }) {
  const { t } = useWords();
  if (item.standing_approval === null) return null;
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

function Removed({ removed }: { removed: NonNullable<NonNullable<Item['placement']>['removed']> }) {
  const { t, format } = useWords();
  const at = format.dateTime(removed.at);
  return (
    <Col gap={4}>
      <Text tone="foul" weight={600}>
        {removed.by_whom === null
          ? t('weeklyReview.out.removed', { at })
          : t('weeklyReview.out.removed_by', { at, who: removed.by_whom })}
      </Text>
      {removed.reason === null ? null : <Text>{removed.reason}</Text>}
      {removed.rule === null ? null : (
        <Text size="small">{t('weeklyReview.out.removed_rule', { rule: removed.rule })}</Text>
      )}
    </Col>
  );
}

/** What the record of the release says of one item, read when a person opens it. */
function More({ item, standingId, pause }: { item: Item; standingId: string; pause: Pause }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead(
    'standing.release_list',
    { standing_approval_id: standingId, state: 'left', since: item.left_at, limit: 200 },
    { events: ['placement.*'] },
  );
  return (
    <Stack gap={12}>
      <Reading read={read}>
        {({ items }) => {
          const one = items.find(({ id }) => id === item.approval_id);
          if (one === undefined) return <Text tone="dim">{t('weeklyReview.out.gone')}</Text>;
          const passed = one.check_results.filter(({ stands }) => stands === 'pass').length;
          const checks = {
            passed: format.number(passed),
            of: format.number(one.check_results.length),
          };
          return (
            <Col gap={8}>
              {one.text === null ? (
                <Text tone="dim">{t('weeklyReview.out.no_text')}</Text>
              ) : (
                <Text>{`${one.text.start}${one.text.length > one.text.start.length ? '…' : ''}`}</Text>
              )}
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
              {one.placement?.last_checked_at === undefined ||
              one.placement.last_checked_at === null ? null : (
                <Text size="small">
                  {t('weeklyReview.out.checked', { at: format.dateTime(one.placement.last_checked_at) })}
                </Text>
              )}
            </Col>
          );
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
      <PauseIt item={item} pause={pause} />
    </Stack>
  );
}

function Left({ item, pause, last }: { item: Item; pause: Pause; last: boolean }) {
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
      {placement === null || placement.removed === null ? null : <Removed removed={placement.removed} />}
      {isOpen && standing !== null ? <More item={item} standingId={standing.id} pause={pause} /> : null}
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

function Whole({ item, pause }: { item: Opened; pause: Pause }) {
  const { t, format } = useWords();
  const go = useGo();
  const { checks, second_reader: reader, placement, body } = item;
  const fields = Object.entries(item.fields ?? {}).flatMap(([key, value]) =>
    typeof value === 'string' && value !== '' ? [{ key, term: key.replaceAll('_', ' '), value }] : [],
  );
  const agreed = reader?.said === 'agreed';
  return (
    <Card
      title={item.title}
      anchor={`opened-${item.approval_id}`}
      edge={item.why === 'removed' ? 'foul' : 'line'}
      actions={<Chip state={item.why === 'removed' ? 'foul' : 'plain'}>{t(whyWords[item.why])}</Chip>}
    >
      <Stack gap={12}>
        {body === null ? null : <Voice>{body}</Voice>}
        {fields.length === 0 ? null : <Facts items={fields} />}
        {body === null && fields.length === 0 ? (
          <Text tone="dim">{t('weeklyReview.out.no_text')}</Text>
        ) : null}
        <Text size="small" tone="dim">
          {[
            ...(item.place === null ? [] : [item.place.name]),
            t('weeklyReview.out.left', { at: format.dateTime(item.left_at) }),
            ...(item.answered === 0 ? [] : [t('weeklyReview.out.answered', { count: item.answered })]),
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
        {placement === null || placement.removed === null ? null : <Removed removed={placement.removed} />}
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
        <PauseIt item={item} pause={pause} />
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

export function WentOut({ week }: { week: Week }) {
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
                <SectionHead title={t('weeklyReview.out.opened')} level={3} />
                {opened.map((item) => (
                  <Whole key={item.approval_id} item={item} pause={pause} />
                ))}
              </>
            )
          }
        >
          <Card title={t('weeklyReview.out.count', { count: items.length })} body="flush">
            <List label={t('weeklyReview.out.title')}>
              {shown.map((item, at) => (
                <Left key={item.approval_id} item={item} pause={pause} last={at === shown.length - 1} />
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
