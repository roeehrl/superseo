/** "Leave it until" on a stop, and on an item that asks for a yes. The thing stays as it is. Chapter 28 section 8.2. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { dayIn, plusDays } from '@superseo/screens/records';
import { Button, DateInput, Field, Modal, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Notice, noonOf } from './today.ts';

const { useAct } = screenHooks('PhoneToday');

const longest = 28;
const refresh = ['notification.list', 'approval.list', 'standing.list'] as const;

function Ask({ notice, title, onClose }: { notice: Notice; title: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { clock, platform, words } = useEngine();
  const [until, setUntil] = useState('');
  const act = useAct('notification.snooze', { refresh: [...refresh] });
  useHold('dialog', true);
  // `notification.snooze` interprets `until` in the caller's own time zone.
  const today = dayIn(clock.now().getTime(), platform.device.timeZone);
  const dayAhead = (days: number) => plusDays(today, days);
  const isDone = act.now.state === 'ok';
  return (
    <Modal
      open
      size="small"
      title={t('phoneToday.act.leave')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="leave"
    >
      <Stack gap={12}>
        <Text weight={600}>{title}</Text>
        <Field label={t('phoneToday.leave.day')} hint={t('phoneToday.leave.about')}>
          <DateInput
            value={until}
            onChange={setUntil}
            min={dayAhead(1)}
            max={dayAhead(longest)}
            anchor="leave-day"
          />
        </Field>
        <ActButton
          act={act}
          input={{ notification_id: notice.id, until }}
          label={t('phoneToday.act.leave_do')}
          kind="ink"
          anchor="leave-do"
          disabled={until === '' || isDone}
          reason={until === '' ? t('phoneToday.leave.needs_day') : undefined}
          done={until === '' ? undefined : t('phoneToday.done.left', { day: format.day(noonOf(until)) })}
        />
      </Stack>
    </Modal>
  );
}

export function LeaveUntil({ notice, title }: { notice: Notice; title: string }) {
  const { t } = useWords();
  const [isAsking, setAsking] = useState(false);
  const again = useAct('notification.snooze', { refresh: [...refresh] });
  const { id, left, can_leave, why_not_leave } = notice;
  if (!can_leave)
    return why_not_leave === null ? null : (
      <Text size="small" tone="faint">
        {why_not_leave.text}
      </Text>
    );
  return (
    <>
      <Row>
        {left?.is_on === true ? (
          <ActButton
            act={again}
            input={{ notification_id: id, until: null }}
            label={t('phoneToday.act.leave_end')}
            name={t('phoneToday.act.leave_end_of', { title })}
            size="small"
            anchor={`leave-end-${id}`}
            elsewhere
          />
        ) : (
          <Button
            label={t('phoneToday.act.leave')}
            name={t('phoneToday.act.leave_of', { title })}
            size="small"
            kind="plain"
            icon="clock"
            iconEnd="right"
            anchor={`leave-${id}`}
            onPress={() => setAsking(true)}
          />
        )}
      </Row>
      <ActAnswer act={again} label={t('phoneToday.act.leave_end')} done={t('phoneToday.done.nudged')} />
      {isAsking ? <Ask notice={notice} title={title} onClose={() => setAsking(false)} /> : null}
    </>
  );
}
