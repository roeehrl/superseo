/** 6. What only a person can do. All of it is optional, and none of it stops the rest. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Button, Card, Empty, List, ListRow, Row, SectionHead, Stack, Text } from '@superseo/ui';
import { ProductName, slash, type Week } from './week.tsx';

const { useRead, useGo } = screenHooks('WeeklyReview');

type Task = Week['only_you']['tasks'][number];
type Other = Week['only_you']['others'][number];

function Doing({ task, last }: { task: Task; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const { draft_id: draft, handoff } = task;
  const open =
    handoff !== null
      ? {
          label: t('weeklyReview.yours.browser'),
          name: t('weeklyReview.yours.browser_name', { name: task.title }),
          href: go.to('BrowserSession', { session: handoff.session_id }),
        }
      : draft !== null
        ? {
            label: t('weeklyReview.yours.brief'),
            name: t('weeklyReview.yours.brief_name', { name: task.title }),
            href: go.to('Brief', { draft }),
          }
        : {
            label: t('weeklyReview.yours.today'),
            name: t('weeklyReview.yours.today_name', { name: task.title }),
            href: go.to('Main'),
          };
  return (
    <ListRow
      title={task.title}
      anchor={`only-you-${task.id}`}
      top
      last={last}
      trail={<Button {...open} size="small" anchor={`do-${task.id}`} />}
      meta={
        <Row wrap gap={8}>
          <ProductName id={task.product_id} />
          {task.route === null ? null : <RouteMark route={task.route} />}
          {task.text_tier === null ? null : <TierMark tier={task.text_tier} />}
          <Text size="small" tone="dim">
            {[
              ...(task.venue === null ? [] : [task.venue.name]),
              t('weeklyReview.yours.due', { day: format.day(task.due_date) }),
              ...(task.minutes === 0 ? [] : [t('weeklyReview.yours.minutes', { count: task.minutes })]),
            ].join(slash)}
          </Text>
        </Row>
      }
    >
      {handoff === null ? null : <Text size="small">{handoff.detail}</Text>}
    </ListRow>
  );
}

function Finishing({ other, last }: { other: Other; last: boolean }) {
  const { t } = useWords();
  const go = useGo();
  const open =
    other.what === 'handoff'
      ? {
          label: t('weeklyReview.yours.browser'),
          name: t('weeklyReview.yours.browser_name', { name: other.title }),
          href: go.to('BrowserSession', { session: other.handoff.session_id }),
        }
      : {
          label: t('weeklyReview.yours.today'),
          name: t('weeklyReview.yours.today_name', { name: other.title }),
          href: go.to('Main'),
        };
  return (
    <ListRow
      title={other.title}
      anchor={`only-you-${other.id}`}
      top
      last={last}
      trail={<Button {...open} size="small" anchor={`do-${other.id}`} />}
      meta={
        <Row wrap gap={8}>
          <ProductName id={other.product_id} />
          {other.minutes === null || other.minutes === 0 ? null : (
            <Text size="small" tone="dim">
              {t('weeklyReview.yours.minutes', { count: other.minutes })}
            </Text>
          )}
        </Row>
      }
    >
      {other.what === 'handoff' ? <Text size="small">{other.handoff.detail}</Text> : null}
    </ListRow>
  );
}

export function OnlyYou({ week }: { week: Week }) {
  const { t, format } = useWords();
  const { tasks, others } = week.only_you;
  const ahead = useRead('queue.get', {}, { events: ['task.*', 'approval.*'] });
  const title = t('weeklyReview.yours.title');
  const all = tasks.length + others.length;
  return (
    <Stack gap={12}>
      <SectionHead title={title} index="06" />
      {all === 0 ? (
        <Card label={title}>
          <Empty icon="hand">{t('weeklyReview.yours.none')}</Empty>
        </Card>
      ) : (
        <>
          <Text tone="dim">{t('weeklyReview.yours.about')}</Text>
          <Card label={title} body="flush">
            <List label={title}>
              {tasks.map((task, at) => (
                <Doing key={task.id} task={task} last={at === all - 1} />
              ))}
              {others.map((other, at) => (
                <Finishing key={other.id} other={other} last={tasks.length + at === all - 1} />
              ))}
            </List>
          </Card>
        </>
      )}
      <Reading read={ahead}>
        {({ week: next }) => (
          <Text>
            {`${t('weeklyReview.yours.week_range', {
              from: format.day(next.from),
              to: format.day(next.to),
            })} ${t('weeklyReview.yours.week_tasks', { count: next.tasks })}, ${t('weeklyReview.yours.week_itself', { count: next.by_itself })}, ${t('weeklyReview.yours.week_faster', { count: next.faster_with_you })}.`}
          </Text>
        )}
      </Reading>
    </Stack>
  );
}
