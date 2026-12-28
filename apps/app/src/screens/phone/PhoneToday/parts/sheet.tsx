/** One item on a sheet: when it comes back, and what it asks of a person where it has no screen of its own. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Button, Field, List, ListRow, Modal, Radios, Stack, Text } from '@superseo/ui';
import { useState } from 'react';

const { useRead, useAct } = screenHooks('PhoneToday');

export interface Sheet {
  readonly what: 'remind' | 'look';
  readonly task_id: string;
  readonly title: string;
}

const hourMs = 3_600_000;
const later = ['hour', 'evening', 'day', 'week'] as const;
const hoursTo = { hour: 1, evening: 4, day: 24, week: 168 } as const satisfies Record<
  (typeof later)[number],
  number
>;
const laterWords = {
  hour: 'phoneToday.later.hour',
  evening: 'phoneToday.later.evening',
  day: 'phoneToday.later.day',
  week: 'phoneToday.later.week',
} as const satisfies Record<(typeof later)[number], string>;

function Remind({ task_id, onDone }: { task_id: string; onDone: (says: string) => void }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [chosen, setChosen] = useState<(typeof later)[number]>('hour');
  // The moment is read once, so that what is shown is what is sent.
  const [now] = useState(() => clock.now().getTime());
  const until = (word: (typeof later)[number]) => new Date(now + hoursTo[word] * hourMs).toISOString();
  const act = useAct('task.snooze', {
    refresh: ['queue.get'],
    onDone: ({ remind_at }) =>
      onDone(t('phoneToday.done.reminds', { at: format.dateTime(remind_at ?? until(chosen)) })),
  });
  return (
    <>
      <Field label={t('phoneToday.remind.when')}>
        <Radios
          value={chosen}
          onChange={setChosen}
          options={later.map((word) => ({
            value: word,
            label: t(laterWords[word]),
            hint: format.dateTime(until(word)),
          }))}
          anchor="remind-when"
        />
      </Field>
      <ActButton
        act={act}
        input={{ task_id, until: until(chosen) }}
        label={t('phoneToday.act.remind')}
        kind="ink"
        anchor="remind-do"
      />
    </>
  );
}

function Look({ task_id }: { task_id: string }) {
  const { t } = useWords();
  const { platform } = useEngine();
  const read = useRead('task.get', { task_id }, { events: ['task.*'] });
  return (
    <Reading read={read}>
      {({ reason, note, url, title, place, steps, after, gates }) => (
        <Stack gap={12} anchor="asked">
          <Text size="small">{reason}</Text>
          {read.state === 'ready'
            ? read.outside.map((text) => <Outside key={text.source} text={text} />)
            : null}
          {note === null ? null : <Text size="small">{note}</Text>}
          {gates.map(({ id, says, needs }) => (
            <Text key={id} size="small" tone="watch">
              {t('phoneToday.task.gate', { gate: says, needs })}
            </Text>
          ))}
          {place === null ? null : (
            <Stack gap={4}>
              <Text weight={600}>{t('phoneToday.task.rules')}</Text>
              {place.rules.map(({ text }) => (
                <Text key={text} size="small">
                  {text}
                </Text>
              ))}
              <Text size="small">{t('phoneToday.task.works', { what: place.works_there })}</Text>
              <Text size="small">{t('phoneToday.task.removed', { what: place.gets_removed })}</Text>
            </Stack>
          )}
          {steps.length === 0 ? null : (
            <List label={t('phoneToday.task.steps')}>
              {steps.map(({ says, url: there }, index) => (
                <ListRow
                  key={says}
                  title={says}
                  last={index === steps.length - 1}
                  trail={
                    there === null ? undefined : (
                      <Button
                        label={t('phoneToday.act.open')}
                        name={t('phoneToday.act.open_of', { title: says })}
                        size="small"
                        icon="open"
                        onPress={() => platform.outside.open(there)}
                      />
                    )
                  }
                />
              ))}
            </List>
          )}
          {after.length === 0 ? null : (
            <Stack gap={4}>
              <Text weight={600}>{t('phoneToday.task.after')}</Text>
              {after.map((one) => (
                <Text key={one} size="small">
                  {one}
                </Text>
              ))}
            </Stack>
          )}
          {url === null ? null : (
            <Button
              label={t('phoneToday.act.open')}
              name={t('phoneToday.act.open_of', { title })}
              icon="open"
              anchor="open-page"
              onPress={() => platform.outside.open(url)}
            />
          )}
        </Stack>
      )}
    </Reading>
  );
}

export function ItemSheet({
  sheet: { what, task_id, title },
  onClose,
  onDone,
}: {
  sheet: Sheet;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  useHold('dialog', true);
  return (
    <Modal
      open
      size="small"
      title={t(what === 'remind' ? 'phoneToday.act.remind' : 'phoneToday.act.look')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="sheet"
    >
      <Stack gap={12}>
        <Text weight={600}>{title}</Text>
        {what === 'remind' ? <Remind task_id={task_id} onDone={onDone} /> : <Look task_id={task_id} />}
      </Stack>
    </Modal>
  );
}
