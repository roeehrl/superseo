/** The weekly review: `/review`. Chapter 18a section 8.9, chapter 28 section 7. */
import { designPhrases } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { runwayEvents } from '@superseo/screens/records';
import { Button, Cols, PageHead, Stack } from '@superseo/ui';
import { After } from './parts/after.tsx';
import { Decided } from './parts/decided.tsx';
import { HowItDid } from './parts/did.tsx';
import { Head } from './parts/head.tsx';
import { WentOut } from './parts/out.tsx';
import { Questions } from './parts/questions.tsx';
import { StandingApprovals } from './parts/standing.tsx';
import type { Week } from './parts/week.tsx';
import { OnlyYou } from './parts/yours.tsx';

const { useRead, useParams, useGo } = screenHooks('WeeklyReview');

function useTitle(week: Week | null, runsAloneUntil: string | null): string {
  const { t, format, locale } = useWords();
  if (runsAloneUntil !== null) return designPhrases(locale).runsAloneUntil(format.day(runsAloneUntil));
  if (week === null) return t('screen.WeeklyReview');
  const { went_out, decided_without } = week.counts;
  return [
    went_out === 0 ? t('weeklyReview.title.none') : t('weeklyReview.title.went_out', { count: went_out }),
    ...(decided_without === 0 ? [] : [t('weeklyReview.title.decided', { count: decided_without })]),
  ].join(' ');
}

function WeeklyReview() {
  const { t, format } = useWords();
  const go = useGo();
  const [{ week: asked }] = useParams();
  const read = useRead('weekly.get', asked === null ? {} : { week: asked }, {
    events: [
      'standing.*',
      'decision.*',
      'approval.*',
      'placement.*',
      'pause.*',
      'notice.*',
      'product.*',
      'task.*',
      'handoff.*',
      'thread.*',
      'opportunity.*',
    ],
  });
  const horizon = useRead('queue.runway_get', {}, { events: runwayEvents });
  const week = read.state === 'ready' ? read.data : null;
  const runsAloneUntil = horizon.state === 'ready' ? horizon.data.runs_alone_until : null;
  const title = useTitle(week, runsAloneUntil);
  const first = week?.is_first === true ? week.first_full_review_on : null;
  return (
    <Stack gap={24}>
      <PageHead
        title={title}
        eyebrow={
          week === null
            ? undefined
            : t('weeklyReview.eyebrow', {
                from: format.day(week.week),
                to: format.day(week.ends_on),
              })
        }
        sub={first === null ? t('weeklyReview.sub') : t('weeklyReview.sub.first', { day: format.day(first) })}
        actions={<Button label={t('weeklyReview.head.main')} {...go.way('Main')} />}
      />
      <Reading read={read}>
        {(data) => (
          <Stack gap={32}>
            <Head week={data} horizon={horizon} />
            <WentOut week={data} outside={read.outside} />
            <HowItDid week={data} />
            <Decided week={data} />
            <StandingApprovals week={data} />
            <Cols min={420} gap={24}>
              <Questions week={data} />
              <OnlyYou week={data} />
            </Cols>
            <After week={data} horizon={horizon} />
          </Stack>
        )}
      </Reading>
    </Stack>
  );
}

export default defineScreen('WeeklyReview', {
  Component: WeeklyReview,
  title: (t) => t('screen.WeeklyReview'),
});
