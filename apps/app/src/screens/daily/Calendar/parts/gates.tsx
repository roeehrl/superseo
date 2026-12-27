/** The gates that are not met: what each holds, what would meet it, and the answer of a person where only they can see. */
import { isPersonGate } from '@superseo/api-contract/ops/main/task';
import { stateWord } from '@superseo/i18n';
import { ActButton, ListReading } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Badge,
  Card,
  Chip,
  Empty,
  Field,
  Heading,
  Input,
  List,
  ListRow,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { type Calendar, type Gate, noonOf } from './days.ts';

const { useAct, useReadPages } = screenHooks('Calendar');

type Check = Act<unknown, InputOf<'main', 'task.gate_check'>>;

/** The tag of a release that is not named yet. The platform then looks for it. */
function ReleaseTag({ gate, act }: { gate: Gate; act: Check }) {
  const { t } = useWords();
  const [tag, setTag] = useState('');
  const isReady = tag.trim() !== '';
  return (
    <Stack gap={8}>
      <Field label={t('calendar.gate.tag')} hint={t('calendar.gate.tag_about')}>
        <Input value={tag} onChange={setTag} maxLength={200} anchor={`tag-${gate.id}`} />
      </Field>
      <ActButton
        act={act}
        input={{ task_id: gate.task_id, answers: [{ gate_id: gate.id, tag: tag.trim() }] }}
        label={t('calendar.gate.set_tag')}
        size="small"
        anchor={`set-tag-${gate.id}`}
        disabled={!isReady}
        reason={isReady ? undefined : t('calendar.gate.needs_tag')}
      />
    </Stack>
  );
}

function OneGate({ gate, act, last }: { gate: Gate; act: Check; last: boolean }) {
  const { t, format, locale } = useWords();
  const { id, task_id, key, says, needs, state, holds, opens_on, evidence, value } = gate;
  const name = { title: says };
  return (
    <ListRow
      anchor={`gate-${id}`}
      title={says}
      last={last}
      trail={
        <Chip state={state === 'failed' ? 'foul' : 'watch'}>{stateWord(locale, 'tasks.gates', state)}</Chip>
      }
    >
      <Stack gap={8}>
        <Text size="small" tone="dim">
          {needs}
        </Text>
        {evidence === null ? null : (
          <Text size="small" tone="faint">
            {evidence}
          </Text>
        )}
        {opens_on === null ? null : (
          <Text size="small">{t('calendar.gate.opens', { day: format.day(noonOf(opens_on)) })}</Text>
        )}
        <Text size="small">{t('calendar.gate.holds', { title: holds })}</Text>
        {isPersonGate(key) ? (
          <Row wrap gap={8} align="start">
            <ActButton
              act={act}
              input={{ task_id, answers: [{ gate_id: id, met: true }] }}
              label={t('calendar.gate.met')}
              name={t('calendar.gate.met_one', name)}
              size="small"
              icon="check"
              anchor={`met-${id}`}
            />
            <ActButton
              act={act}
              input={{ task_id, answers: [{ gate_id: id, met: false }] }}
              label={t('calendar.gate.not_met')}
              name={t('calendar.gate.not_met_one', name)}
              size="small"
              kind="ghost"
              anchor={`not-met-${id}`}
            />
          </Row>
        ) : key === 'release_tagged' && value === null ? (
          <ReleaseTag gate={gate} act={act} />
        ) : (
          <Row>
            <ActButton
              act={act}
              input={{ task_id, answers: [] }}
              label={t('calendar.gate.look')}
              name={t('calendar.gate.look_one', name)}
              size="small"
              icon="refresh"
              anchor={`look-${id}`}
            />
          </Row>
        )}
      </Stack>
    </ListRow>
  );
}

/** Tasks that are held on days that this calendar does not show, or for something that is no gate. */
function Held({ data, product_id }: { data: Calendar; product_id: string | undefined }) {
  const { t, format } = useWords();
  const read = useReadPages(
    'task.list',
    { states: ['held'], limit: 20, ...(product_id === undefined ? {} : { product_id }) },
    { events: ['task.*'] },
  );
  const shown = new Set(data.days.flatMap(({ gates }) => gates.map(({ task_id }) => task_id)));
  return (
    <ListReading read={read} empty={null}>
      {(items) => {
        const others = items.filter(({ id }) => !shown.has(id));
        return others.length === 0 ? null : (
          <Stack gap={0}>
            <Row padX={16} padY={8}>
              <Heading level={3}>{t('calendar.gate.held')}</Heading>
            </Row>
            <List label={t('calendar.gate.held')}>
              {others.map(({ id, title, held_reason, due_date }, index) => (
                <ListRow
                  key={id}
                  anchor={`held-${id}`}
                  title={title}
                  meta={t('calendar.gate.planned', { day: format.day(noonOf(due_date)) })}
                  last={index === others.length - 1}
                >
                  {held_reason === null ? null : (
                    <Text size="small" tone="dim">
                      {held_reason}
                    </Text>
                  )}
                </ListRow>
              ))}
            </List>
          </Stack>
        );
      }}
    </ListReading>
  );
}

export function Gates({ data, product_id }: { data: Calendar; product_id: string | undefined }) {
  const { t, format } = useWords();
  const act = useAct('task.gate_check', { refresh: ['queue.calendar', 'task.list'] });
  const gates = data.days.flatMap((day) => day.gates);
  return (
    <Card
      level={2}
      title={t('calendar.gate.title')}
      actions={gates.length === 0 ? undefined : <Badge>{format.number(gates.length)}</Badge>}
      body="flush"
      footer={
        <Text size="small" tone="dim">
          {t('calendar.gate.about')}
        </Text>
      }
    >
      {gates.length === 0 ? (
        <Empty>{t('calendar.gate.none')}</Empty>
      ) : (
        <List label={t('calendar.gate.title')}>
          {gates.map((gate, index) => (
            <OneGate key={gate.id} gate={gate} act={act} last={index === gates.length - 1} />
          ))}
        </List>
      )}
      <Held data={data} product_id={product_id} />
    </Card>
  );
}
