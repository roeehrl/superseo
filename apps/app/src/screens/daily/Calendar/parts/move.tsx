/** Moving a task to another day. There is nothing to drag: this is the one way, for everybody. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { DateInput, Field, Input, Modal, Stack, Text } from '@superseo/ui';
import { noonOf, type Task } from './days.ts';

const { useForm } = screenHooks('Calendar');

export function MoveTask({
  task,
  today,
  onClose,
  onMoved,
}: {
  task: Task;
  today: string;
  onClose: () => void;
  onMoved: (day: string) => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  const form = useForm('task.update', {
    record: task.id,
    initial: { task_id: task.id, due_date: task.due_date },
    refresh: ['queue.calendar', 'task.list', 'queue.runway_get'],
    onDone: ({ due_date }) => onMoved(due_date),
  });
  const date = form.field('due_date');
  const reason = form.field('reason');
  const isSame = date.value === task.due_date || date.value === undefined || date.value === '';
  return (
    <Modal
      open
      size="small"
      title={t('calendar.move.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="move"
    >
      <Stack>
        <Text weight={600}>{task.title}</Text>
        <Text size="small" tone="dim">
          {t('calendar.move.now', { day: format.day(noonOf(task.due_date)) })}
        </Text>
        <Field label={t('calendar.move.day')} error={date.error}>
          <DateInput value={date.value ?? ''} onChange={date.onChange} min={today} anchor="move-day" />
        </Field>
        <Field label={t('calendar.move.reason')} hint={t('calendar.move.reason_about')} error={reason.error}>
          <Input
            value={reason.value ?? ''}
            onChange={(text) => reason.onChange(text === '' ? undefined : text)}
            maxLength={1000}
            anchor="move-reason"
          />
        </Field>
        <ActButton
          form={form}
          label={t('calendar.move.act')}
          kind="ink"
          anchor="move-act"
          disabled={isSame}
          reason={isSame ? t('calendar.move.same') : undefined}
        />
      </Stack>
    </Modal>
  );
}
