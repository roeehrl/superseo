/** The week, whose review it is, whether it is open, and the way through the seven parts. */

import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import type { DataOf } from '@superseo/screens/define';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import { Button, Card, Col, Cols, Link, Row, Stack, Text, Way } from '@superseo/ui';
import { dayAfter, type Week } from './week.tsx';

const { useParams, useGo } = screenHooks('WeeklyReview');

const dayWords = {
  monday: 'weeklyReview.head.day.monday',
  tuesday: 'weeklyReview.head.day.tuesday',
  wednesday: 'weeklyReview.head.day.wednesday',
  thursday: 'weeklyReview.head.day.thursday',
  friday: 'weeklyReview.head.day.friday',
  saturday: 'weeklyReview.head.day.saturday',
  sunday: 'weeklyReview.head.day.sunday',
} as const satisfies Record<NonNullable<Week['review']>['day'], string>;

function Review({ week }: { week: Week }) {
  const { t, format } = useWords();
  const go = useGo();
  const [, setParams] = useParams();
  const { review } = week;
  // The week after has a review of its own once it is over on the review day before the next one.
  const hasAfter = review !== null && dayAfter(week.ends_on, 14) < review.next_on;
  return (
    <Stack gap={12}>
      {review === null ? (
        <Text>{t('weeklyReview.after.not_yours')}</Text>
      ) : (
        <Col gap={4} anchor="review">
          <Text weight={600}>
            {review.closed_at === null
              ? t(week.is_due ? 'weeklyReview.head.open' : 'weeklyReview.head.not_due')
              : review.minutes === null
                ? t('weeklyReview.head.closed', { at: format.dateTime(review.closed_at) })
                : t('weeklyReview.head.closed_minutes', {
                    at: format.dateTime(review.closed_at),
                    count: review.minutes,
                  })}
          </Text>
          {review.closed_at === null ? null : <Text>{t('weeklyReview.head.closed_about')}</Text>}
          {review.opened_at === null || review.closed_at !== null ? null : (
            <Text tone="dim">{t('weeklyReview.head.opened', { at: format.dateTime(review.opened_at) })}</Text>
          )}
          <Text tone="dim">
            {`${t(dayWords[review.day])}. ${t('weeklyReview.head.next', { day: format.day(review.next_on) })}.`}
          </Text>
          <Link href={go.to('Notifications')} anchor="review-day">
            {t('weeklyReview.head.change_day')}
          </Link>
        </Col>
      )}
      <Row wrap>
        <Button
          label={t('weeklyReview.head.before')}
          icon="left"
          size="small"
          anchor="week-before"
          onPress={() => setParams({ week: dayAfter(week.week, -7) }, { push: true })}
        />
        {hasAfter ? (
          <Button
            label={t('weeklyReview.head.after')}
            iconEnd="right"
            size="small"
            anchor="week-after"
            onPress={() => setParams({ week: dayAfter(week.week, 7) }, { push: true })}
          />
        ) : null}
      </Row>
    </Stack>
  );
}

function Steps({ week }: { week: Week }) {
  const { t } = useWords();
  const { standing, decided_without, only_you } = week;
  const undoable = decided_without.items.filter(({ can_undo }) => can_undo).length;
  const look = standing.ending.length + standing.paused.length + standing.proposed.length;
  const yours = only_you.tasks.length + only_you.others.length;
  const none = t('weeklyReview.steps.note.none');
  const isClosed = week.review !== null && week.review.closed_at !== null;
  const questionsCount = week.questions.length + week.outside_lessons.length + week.rollback_tasks.length;
  const steps = [
    {
      key: 'out',
      label: t('weeklyReview.out.title'),
      note:
        week.counts.went_out === 0
          ? none
          : t('weeklyReview.steps.note.items', { count: week.counts.went_out }),
    },
    { key: 'did', label: t('weeklyReview.did.title') },
    {
      key: 'decided',
      label: t('weeklyReview.decided.title'),
      note: undoable === 0 ? none : t('weeklyReview.steps.note.undo', { count: undoable }),
    },
    {
      key: 'standing',
      label: t('weeklyReview.standing.title'),
      note: look === 0 ? none : t('weeklyReview.steps.note.standing', { count: look }),
    },
    {
      key: 'questions',
      label: t('weeklyReview.questions.title'),
      note: questionsCount === 0 ? none : t('weeklyReview.steps.note.items', { count: questionsCount }),
    },
    {
      key: 'yours',
      label: t('weeklyReview.yours.title'),
      note: yours === 0 ? none : t('weeklyReview.steps.note.optional', { count: yours }),
    },
    { key: 'after', label: t('weeklyReview.after.title') },
  ];
  // The page is read from top to bottom and nobody says how far they came, so a step is done with the review.
  return (
    <Way
      label={t('weeklyReview.steps.label')}
      words={{
        done: t('weeklyReview.steps.done'),
        now: t('weeklyReview.steps.now'),
        ahead: t('weeklyReview.steps.ahead'),
        failed: t('weeklyReview.steps.failed'),
      }}
      steps={steps.map((step, index) => ({
        ...step,
        label: `${index + 1} · ${step.label}`,
        state: isClosed ? ('done' as const) : index === 0 ? ('now' as const) : ('ahead' as const),
      }))}
    />
  );
}

export function Head({ week, horizon }: { week: Week; horizon: Read<DataOf<'main', 'queue.runway_get'>> }) {
  const { t } = useWords();
  return (
    <Stack>
      <Card title={t('weeklyReview.horizon.before')} level={2} anchor="horizon-before">
        <Reading read={horizon}>{(data) => <RunsAloneUntil data={data} />}</Reading>
      </Card>
      <Cols min={340}>
        <Card title={t('weeklyReview.steps.label')} level={2}>
          <Steps week={week} />
        </Card>
        <Card label={t('weeklyReview.head.main')}>
          <Review week={week} />
        </Card>
      </Cols>
    </Stack>
  );
}
