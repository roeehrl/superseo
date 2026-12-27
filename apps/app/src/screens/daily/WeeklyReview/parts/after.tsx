/** 7. Until when it runs alone, with what was just decided, and closing the review. */
import { designPhrases } from '@superseo/i18n';
import { ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import { Card, SectionHead, Stack, Text } from '@superseo/ui';
import { RunsAloneSummary } from '../../StandingApprovals/parts/horizon-text.tsx';
import { refresh, type Week } from './week.tsx';

const { useAct } = screenHooks('WeeklyReview');

export function After({ week, horizon }: { week: Week; horizon: Read<DataOf<'main', 'queue.runway_get'>> }) {
  const { t, format, locale } = useWords();
  const close = useAct('weekly.close', { refresh });
  const { review } = week;
  const closed = close.now.state === 'ok' ? close.now.data : null;
  const isClosed = closed !== null || (review !== null && review.closed_at !== null);
  const until =
    closed !== null
      ? closed.runs_alone.until
      : isClosed
        ? horizon.state === 'ready'
          ? horizon.data.runs_alone_until
          : week.runs_alone.until
        : null;
  return (
    <Stack gap={12}>
      <SectionHead title={t('weeklyReview.after.title')} index="07" />
      <Card label={t('weeklyReview.after.title')} ground="chart">
        <Stack>
          <Text>{t('weeklyReview.after.about')}</Text>
          <Reading read={horizon}>
            {(data) => (
              <Stack gap={12}>
                <RunsAloneSummary data={data} />
                <RunsAloneUntil data={data} board />
              </Stack>
            )}
          </Reading>
          {review === null ? null : (
            <Stack gap={8} anchor="close">
              <Text tone="dim">{t('weeklyReview.after.close_about')}</Text>
              {review.closed_at !== null && closed === null ? (
                <Text>
                  {t('weeklyReview.after.closed_already', { at: format.dateTime(review.closed_at) })}
                </Text>
              ) : (
                <ActButton
                  act={close}
                  input={{ week: week.week }}
                  label={t('weeklyReview.after.close')}
                  icon="check"
                  kind="primary"
                  anchor="close-review"
                  disabled={closed !== null}
                  done={t('weeklyReview.after.closed')}
                />
              )}
              {until === null ? null : (
                <Text weight={600} anchor="last-line">
                  {`${designPhrases(locale).runsAloneUntil(format.day(until))}.`}
                </Text>
              )}
            </Stack>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
