/** Quiet hours, time zone, daily digest, and weekly review day. Chapter 18b section 3.6. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Card, Checkbox, Cols, Field, Input, Link, Row, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct, useGo } = screenHooks('Notifications');

type Weekday = DataOf<'main', 'notification.schedule_get'>['review_day'];

const timeOfDayPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const weekdays: readonly Weekday[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];
const dayWords = {
  monday: 'notifications.day.monday',
  tuesday: 'notifications.day.tuesday',
  wednesday: 'notifications.day.wednesday',
  thursday: 'notifications.day.thursday',
  friday: 'notifications.day.friday',
  saturday: 'notifications.day.saturday',
  sunday: 'notifications.day.sunday',
} as const satisfies Record<Weekday, string>;

export function ScheduleSection() {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead('notification.schedule_get', {}, { events: ['notification.*'] });
  const saveAct = useAct('notification.schedule_set', {
    refresh: ['notification.schedule_get'],
    onDone: () => {
      setQuietOn(null);
      setQuietFrom(null);
      setQuietUntil(null);
      setZoneDraft(null);
      setDigestOn(null);
      setDigestAt(null);
      setReviewDay(null);
    },
  });

  const [quietOn, setQuietOn] = useState<boolean | null>(null);
  const [quietFrom, setQuietFrom] = useState<string | null>(null);
  const [quietUntil, setQuietUntil] = useState<string | null>(null);
  const [zoneDraft, setZoneDraft] = useState<string | null>(null);
  const [digestOn, setDigestOn] = useState<boolean | null>(null);
  const [digestAt, setDigestAt] = useState<string | null>(null);
  const [reviewDay, setReviewDay] = useState<Weekday | null>(null);

  const isDirty =
    quietOn !== null ||
    quietFrom !== null ||
    quietUntil !== null ||
    zoneDraft !== null ||
    digestOn !== null ||
    digestAt !== null ||
    reviewDay !== null;
  useHold('dirty', isDirty);

  return (
    <Card level={2} title={t('notifications.schedule.title')} anchor="schedule">
      <Reading read={read}>
        {(data) => {
          const isQuiet = quietOn ?? data.quiet_hours !== null;
          const fromVal = quietFrom ?? data.quiet_hours?.from ?? '22:00';
          const untilVal = quietUntil ?? data.quiet_hours?.until ?? '07:00';
          const zoneVal = zoneDraft ?? data.time_zone;
          const isDigest = digestOn ?? data.digest_on;
          const digestVal = digestAt ?? data.digest_at;
          const dayVal = reviewDay ?? data.review_day;

          const fromValid = !isQuiet || timeOfDayPattern.test(fromVal.trim());
          const untilValid = !isQuiet || timeOfDayPattern.test(untilVal.trim());
          const digestValid = !isDigest || digestVal.trim() === '' || timeOfDayPattern.test(digestVal.trim());
          const hasError = !fromValid || !untilValid || !digestValid;
          const quietChanged = quietOn !== null || quietFrom !== null || quietUntil !== null;

          // Only send fields the user actually edited so inherited time_zone/digest_at stay inherited.
          const input = {
            ...(quietChanged
              ? { quiet_hours: isQuiet ? { from: fromVal.trim(), until: untilVal.trim() } : null }
              : {}),
            ...(zoneDraft === null ? {} : { time_zone: zoneDraft.trim() === '' ? null : zoneDraft.trim() }),
            ...(digestOn === null ? {} : { digest_on: isDigest }),
            ...(digestAt === null ? {} : { digest_at: digestAt.trim() === '' ? null : digestAt.trim() }),
            ...(reviewDay === null ? {} : { review_day: dayVal }),
          };

          return (
            <Stack gap={16}>
              <Cols min={240}>
                <Stack gap={8}>
                  <Checkbox
                    label={t('notifications.schedule.quiet_on')}
                    checked={isQuiet}
                    onChange={(next) => setQuietOn(next)}
                    anchor="schedule-quiet-on"
                  />
                  {isQuiet ? (
                    <Row gap={8}>
                      <Field
                        label={t('notifications.schedule.quiet_from')}
                        error={fromValid ? undefined : t('notifications.schedule.time_invalid')}
                      >
                        <Input
                          value={fromVal}
                          onChange={setQuietFrom}
                          anchor="schedule-quiet-from"
                          maxLength={5}
                        />
                      </Field>
                      <Field
                        label={t('notifications.schedule.quiet_until')}
                        error={untilValid ? undefined : t('notifications.schedule.time_invalid')}
                      >
                        <Input
                          value={untilVal}
                          onChange={setQuietUntil}
                          anchor="schedule-quiet-until"
                          maxLength={5}
                        />
                      </Field>
                    </Row>
                  ) : null}
                  <Text size="tiny" tone="faint">
                    {t('notifications.schedule.quiet_hint')}
                  </Text>
                </Stack>

                <Stack gap={8}>
                  <Checkbox
                    label={t('notifications.schedule.digest_on')}
                    checked={isDigest}
                    onChange={(next) => setDigestOn(next)}
                    anchor="schedule-digest-on"
                  />
                  <Field
                    label={t('notifications.schedule.digest_at')}
                    error={digestValid ? undefined : t('notifications.schedule.time_invalid')}
                  >
                    <Input
                      value={digestVal}
                      onChange={setDigestAt}
                      disabled={!isDigest}
                      anchor="schedule-digest-at"
                      maxLength={5}
                    />
                  </Field>
                  {isDigest && data.next_digest_at !== null ? (
                    <Text size="tiny" tone="dim">
                      {t('notifications.schedule.digest_next', {
                        at: format.dateTime(data.next_digest_at),
                      })}
                    </Text>
                  ) : !isDigest ? (
                    <Text size="tiny" tone="faint">
                      {t('notifications.schedule.digest_off_hint')}
                    </Text>
                  ) : null}
                </Stack>

                <Stack gap={8}>
                  <Field label={t('notifications.schedule.review_day')}>
                    <Select
                      label={t('notifications.schedule.review_day')}
                      closeLabel={t('answer.close')}
                      value={dayVal}
                      options={weekdays.map((day) => ({ value: day, label: t(dayWords[day]) }))}
                      anchor="schedule-review-day"
                      onChange={(next) => setReviewDay(next)}
                    />
                  </Field>
                  <Text size="tiny" tone="dim">
                    {t('notifications.schedule.review_next', { day: format.day(data.next_review_on) })}
                  </Text>
                  {data.last_review === null ? null : (
                    <Text size="tiny" tone="faint">
                      {t('notifications.schedule.review_last', {
                        at: format.dateTime(data.last_review.closed_at),
                      })}
                    </Text>
                  )}
                  <Link href={go.to('WeeklyReview')}>{t('notifications.schedule.review_link')}</Link>
                </Stack>
              </Cols>

              <Field
                label={t('notifications.schedule.zone')}
                hint={
                  data.time_zone_is_own
                    ? t('notifications.schedule.zone_own')
                    : t('notifications.schedule.zone_inherited')
                }
              >
                <Input value={zoneVal} onChange={setZoneDraft} anchor="schedule-timezone" maxLength={100} />
              </Field>

              <Row>
                <ActButton
                  act={saveAct}
                  input={input}
                  label={t('notifications.schedule.save')}
                  kind="ink"
                  size="small"
                  anchor="schedule-save"
                  disabled={!isDirty || hasError}
                  done={t('notifications.schedule.saved')}
                />
              </Row>
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
