/**
 * "Leave it until" for a standing approval that is paused or ends soon. Its notices stop nudging until the chosen
 * day; the standing approval stays as it is. Chapter 18a sections 8.9–8.11, chapter 28 section 8.2.
 */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, useEngine, useHold, useWords } from '@superseo/screens/define';
import { type Left, plusDays, useLeftWords } from '@superseo/screens/records';
import { Button, DateInput, Field, Modal, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { dayOf } from './terms.tsx';

type SnoozeAct = Act<unknown, InputOf<'main', 'notification.snooze'>>;

export interface LeaveWords {
  readonly open: string;
  readonly open_of: string;
  readonly end: string;
  readonly end_of: string;
  readonly day: string;
  readonly about: string;
  readonly needs_day: string;
  readonly send: string;
  readonly done: (day: string) => string;
  readonly ended: string;
  readonly hint: string;
}

const longestDays = 28;

function Ask({
  notificationId,
  snooze,
  title,
  words,
  onClose,
}: {
  notificationId: string;
  snooze: SnoozeAct;
  title: string;
  words: LeaveWords;
  onClose: () => void;
}) {
  const { format } = useWords();
  const { clock, words: engineWords } = useEngine();
  const [until, setUntil] = useState('');
  useHold('dialog', true);
  const today = dayOf(clock.now().getTime());
  const isDone = snooze.now.state === 'ok';
  return (
    <Modal
      open
      size="small"
      title={words.open}
      closeLabel={engineWords('answer.close')}
      onClose={onClose}
      anchor="leave"
    >
      <Stack gap={12}>
        <Text weight={600}>{title}</Text>
        <Field label={words.day} hint={words.about}>
          <DateInput
            value={until}
            onChange={setUntil}
            min={plusDays(today, 1)}
            max={plusDays(today, longestDays)}
            anchor="leave-day"
          />
        </Field>
        <ActButton
          act={snooze}
          input={{ notification_id: notificationId, until }}
          label={words.send}
          kind="ink"
          anchor="leave-do"
          disabled={until === '' || isDone}
          reason={until === '' ? words.needs_day : undefined}
          done={until === '' ? undefined : words.done(format.day(until))}
        />
      </Stack>
    </Modal>
  );
}

export function LeaveUntil({
  id,
  notice,
  leftUntil,
  title,
  snooze,
  words,
  showHint = true,
}: {
  id: string;
  notice: { readonly notification_id: string } | null;
  leftUntil: Omit<Left, 'is_on'> | null;
  title: string;
  snooze: SnoozeAct;
  words: LeaveWords;
  showHint?: boolean;
}) {
  const [isAsking, setAsking] = useState(false);
  const said = useLeftWords();
  const isLeft = leftUntil !== null;
  return (
    <Stack gap={4}>
      {leftUntil === null ? (
        showHint ? (
          <Text size="small" tone="dim">
            {words.hint}
          </Text>
        ) : null
      ) : (
        <Text weight={600} anchor={`left-until-${id}`}>
          {said({ ...leftUntil, is_on: true })}
        </Text>
      )}
      {notice === null ? null : (
        <Row>
          {isLeft ? (
            <ActButton
              act={snooze}
              input={{ notification_id: notice.notification_id, until: null }}
              label={words.end}
              name={words.end_of}
              size="small"
              anchor={`leave-end-${id}`}
              elsewhere
            />
          ) : (
            <Button
              label={words.open}
              name={words.open_of}
              size="small"
              kind="ghost"
              icon="clock"
              anchor={`leave-${id}`}
              onPress={() => setAsking(true)}
            />
          )}
        </Row>
      )}
      {notice === null ? null : <ActAnswer act={snooze} label={words.end} done={words.ended} />}
      {isAsking && notice !== null ? (
        <Ask
          notificationId={notice.notification_id}
          snooze={snooze}
          title={title}
          words={words}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </Stack>
  );
}
