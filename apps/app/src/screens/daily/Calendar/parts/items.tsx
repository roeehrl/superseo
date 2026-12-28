/** What stands on one day: its tasks, what leaves, gates, readings, ends, and what is decided without a person. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Col, Icon, IconButton, Link, ProductDot, productColor, Row, Stack, Text } from '@superseo/ui';
import type { ComponentProps, ReactNode } from 'react';
import { useState } from 'react';
import { movePageOf } from '../../Main/parts/today.ts';
import { type Beside, howWords, useTaskDetail, useTaskPage } from './context.ts';
import {
  type Day,
  howOf,
  type Marks,
  mayMove,
  monthDayOf,
  noonOf,
  type Task,
  type Tone,
  toneOf,
} from './days.ts';

const { useGo } = screenHooks('Calendar');

export const surfaceWords = {
  search: 'calendar.surface.search',
  answers: 'calendar.surface.answers',
  stores: 'calendar.surface.stores',
  oss: 'calendar.surface.oss',
  communities: 'calendar.surface.communities',
  outreach: 'calendar.surface.outreach',
  measure: 'calendar.surface.measure',
  knowledge: 'calendar.surface.knowledge',
  chrome_web_store: 'calendar.surface.chrome_web_store',
  app_store: 'calendar.surface.app_store',
  google_play: 'calendar.surface.google_play',
  reddit: 'calendar.surface.reddit',
  hacker_news: 'calendar.surface.hacker_news',
  github: 'calendar.surface.github',
  x: 'calendar.surface.x',
  linkedin: 'calendar.surface.linkedin',
  mastodon: 'calendar.surface.mastodon',
  bluesky: 'calendar.surface.bluesky',
  product_hunt: 'calendar.surface.product_hunt',
} as const;
export const isKnownSurface = (surface: string): surface is keyof typeof surfaceWords =>
  Object.hasOwn(surfaceWords, surface);

const separator = ' · ';
type IconName = ComponentProps<typeof Icon>['name'];

/** One line of a day: its mark, its name and what to know of it. */
function Line({
  icon,
  tone,
  href,
  title,
  meta,
  anchor,
  dot,
  beside,
  isClosed = false,
}: {
  icon?: IconName;
  tone: Tone;
  href?: string | undefined;
  title: string;
  meta?: string | undefined;
  anchor?: string;
  /** The product, under the icon, so that the title keeps the width. */
  dot?: ReactNode;
  beside?: ReactNode;
  isClosed?: boolean;
}) {
  return (
    <Col gap={0} anchor={anchor} label={title}>
      <Row gap={4} align="start">
        <Col gap={4}>
          {icon === undefined ? null : <Icon name={icon} size={12} />}
          {dot}
        </Col>
        <Col gap={0} grow>
          {href === undefined ? (
            <Text size="small" strike={isClosed}>
              {title}
            </Text>
          ) : (
            <Link size="small" href={href}>
              {title}
            </Link>
          )}
          {meta === undefined ? null : (
            <Text size="tiny" tone={tone}>
              {meta}
            </Text>
          )}
        </Col>
        {beside}
      </Row>
    </Col>
  );
}

const icons = {
  by_itself: 'route',
  waits: 'approve',
  approved: 'route',
  by_hand: 'hand',
  nothing: 'compass',
  done: 'check',
  closed: 'x',
  held: 'lock',
  not_posted: 'x',
} as const satisfies Record<ReturnType<typeof howOf>, IconName>;

export function TaskLine({ task, day, beside }: { task: Task; day: Day; beside: Beside }) {
  const { t, format } = useWords();
  const pageOf = useTaskPage();
  const detailOf = useTaskDetail();
  const how = howOf(task, day.date, beside);
  const product = beside.products.find(({ id }) => id === task.product_id);
  const release = day.leaving.find(({ task_id }) => task_id === task.id);
  const time = release === undefined ? task.due_time : format.time(release.leaves_at);
  const detail = detailOf(task, how);
  return (
    <Line
      anchor={`task-${task.id}`}
      icon={icons[how]}
      tone={toneOf[how]}
      title={task.title}
      href={pageOf(task, how, beside.products, release?.approval_id)}
      isClosed={how === 'closed'}
      meta={[
        ...(time === null ? [] : [time]),
        t(howWords[how]),
        ...(product === undefined ? [] : [product.name]),
        ...(detail === null ? [] : [detail]),
      ].join(separator)}
      dot={product === undefined ? null : <ProductDot color={productColor(product.place)} />}
      beside={
        mayMove(task) ? (
          <IconButton
            icon="calendar"
            size="small"
            label={t('calendar.move.one', { title: task.title })}
            anchor={`move-${task.id}`}
            onPress={() => beside.onMove(task)}
          />
        ) : null
      }
    />
  );
}

/** What stands on the day and is no task. */
export function OtherLines({
  day,
  marks,
  beside,
  isCompact,
}: {
  day: Day;
  marks: Marks;
  beside: Beside;
  isCompact: boolean;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const nameOf = (id: string | null) => beside.products.find((one) => one.id === id)?.name;
  const keyOf = (id: string | null) => beside.products.find((one) => one.id === id)?.key;
  /** Where the stop is moved: delegates to the same mapping as Today (`Main`). */
  const stopPage = (stop: NonNullable<Marks['stop']>): string =>
    movePageOf(stop, beside.products, go) ?? go.to('Main', {});
  const alone = day.leaving.filter(({ task_id }) => !day.tasks.some(({ id }) => id === task_id));
  return (
    <>
      {marks.stop === null ? null : (
        <Line
          anchor="first-stop"
          icon="flag"
          tone="magenta"
          title={t('calendar.mark.first_stop')}
          meta={t('calendar.mark.stop_why', { stream: marks.stop.name, move: marks.stop.move.words })}
          href={stopPage(marks.stop)}
        />
      )}
      {marks.isLast ? <Line icon="flag" tone="sea" title={t('calendar.mark.last')} /> : null}
      {alone.map(({ approval_id, title, leaves_at, standing_approval_id }) => (
        <Line
          key={approval_id}
          icon="route"
          tone="sea"
          title={title}
          href={go.to('ApprovalDetail', { approval: approval_id })}
          meta={[
            format.time(leaves_at),
            t(standing_approval_id === null ? 'calendar.how.approved' : 'calendar.how.by_itself'),
          ].join(separator)}
        />
      ))}
      {day.gates.map(({ id, says, holds }) => (
        <Line
          key={id}
          icon="lock"
          tone="watch"
          title={says}
          meta={t('calendar.item.gate', { title: holds })}
        />
      ))}
      {day.readings.map(({ id, product_id, state }) => {
        const key = keyOf(product_id);
        return (
          <Line
            key={id}
            icon="sounding"
            tone="faint"
            title={t('calendar.item.reading', { product: nameOf(product_id) ?? '' })}
            meta={t(readings[state])}
            href={key === undefined ? undefined : go.to('ProductAIAnswers', { product: key })}
          />
        );
      })}
      {marks.ends.map(({ id, sentence, product, place }) => (
        <Line
          key={id}
          icon="approve"
          tone="magenta"
          title={
            product === null || place === null
              ? sentence
              : t('calendar.mark.standing', { product: product.name, place: place.name })
          }
          meta={t('calendar.mark.ends')}
          href={go.to('StandingApprovalDetail', { standing: id })}
        />
      ))}
      {isCompact && marks.decisions.length > 1 ? (
        <Line
          icon="clock"
          tone="watch"
          title={t('calendar.decides.many', { count: marks.decisions.length })}
          meta={t('calendar.decides.nobody')}
          href={go.to('WeeklyReview', {})}
        />
      ) : (
        marks.decisions.map(({ id, title, default_action: then, answer_by }) => (
          <Line
            key={id}
            icon="clock"
            tone="watch"
            title={title}
            meta={[
              ...(answer_by === null ? [] : [format.time(answer_by)]),
              ...(then === null || then === 'wait' ? [] : [t(thens[then])]),
            ].join(separator)}
          />
        ))
      )}
      {day.dated_changes.map(({ id, surface, what }) => {
        const surfaceName = isKnownSurface(surface) ? t(surfaceWords[surface]) : surface;
        return (
          <Line
            key={id}
            icon="info"
            tone="faint"
            title={what?.title ?? t('calendar.item.change', { surface: surfaceName })}
            meta={what === null ? undefined : surfaceName}
          />
        );
      })}
    </>
  );
}

const thens = {
  accept: 'calendar.decides.accept',
  apply: 'calendar.decides.apply',
  release: 'calendar.decides.release',
  write_without: 'calendar.decides.write_without',
} as const;

export const readings = {
  due: 'calendar.reading.due',
  read: 'calendar.reading.read',
  read_again: 'calendar.reading.read_again',
} as const satisfies Record<Day['readings'][number]['state'], string>;

/** A day with its date over it. Today says so. */
export function OneDay({
  day,
  marks,
  beside,
  isWide = false,
  isCompact = false,
}: {
  day: Day;
  marks: Marks;
  beside: Beside;
  /** With the day of the week, where no head of a column says it. */
  isWide?: boolean;
  /** One of seven beside each other: what is decided without a person is one line. */
  isCompact?: boolean;
}) {
  const { t, format, locale } = useWords();
  const [expanded, setExpanded] = useState(false);
  const isToday = day.date === beside.today;
  const label = format.day(noonOf(day.date));
  const maxCompactTasks = 3;
  const visibleTasks = isCompact && !expanded ? day.tasks.slice(0, maxCompactTasks) : day.tasks;
  const hiddenCount = isCompact && !expanded ? Math.max(0, day.tasks.length - maxCompactTasks) : 0;
  return (
    <Col gap={8} anchor={`day-${day.date}`} label={label}>
      <Row gap={4} wrap>
        <Text
          size={isWide ? 'body' : 'small'}
          weight={isToday ? 600 : 400}
          tone={day.date < beside.today ? 'faint' : 'ink'}
        >
          {isWide ? label : monthDayOf(day.date, locale)}
        </Text>
        {isToday ? (
          <Text size="tiny" tone="magenta" weight={600}>
            {t('calendar.today')}
          </Text>
        ) : null}
      </Row>
      <Stack gap={6}>
        {visibleTasks.map((task) => (
          <TaskLine key={task.id} task={task} day={day} beside={beside} />
        ))}
        {hiddenCount > 0 ? (
          <Link size="tiny" onPress={() => setExpanded(true)}>
            {t('calendar.more', { count: hiddenCount })}
          </Link>
        ) : isCompact && expanded && day.tasks.length > maxCompactTasks ? (
          <Link size="tiny" onPress={() => setExpanded(false)}>
            {t('calendar.less')}
          </Link>
        ) : null}
        <OtherLines day={day} marks={marks} beside={beside} isCompact={isCompact} />
      </Stack>
    </Col>
  );
}
