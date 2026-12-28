/** The gates before the post, each with its evidence, and what a person answers of them. Chapter 18a section 8.5. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Cols, Field, Input, Row, Stack, Strong, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Gate, gateLooks, isOpen, isYours, noonOf, type Task, taskReads, wantsTag } from './brief.ts';

const { useAct } = screenHooks('Brief');

type Check = Act<unknown, InputOf<'main', 'task.gate_check'>>;

/** The tag of the release, which the platform then looks for. */
function TagField({ task, gate, check }: { task: Task; gate: Gate; check: Check }) {
  const { t } = useWords();
  const [tag, setTag] = useState('');
  return (
    <Stack gap={8}>
      <Field label={t('brief.gates.tag')} hint={t('brief.gates.tag_hint')}>
        <Input value={tag} onChange={setTag} mono maxLength={100} anchor={`tag-${gate.id}`} />
      </Field>
      <Row>
        <ActButton
          act={check}
          input={{ task_id: task.id, answers: [{ gate_id: gate.id, tag: tag.trim() }] }}
          label={t('brief.gates.tag_save')}
          size="small"
          anchor={`tag-save-${gate.id}`}
          disabled={tag.trim() === ''}
          elsewhere
        />
      </Row>
    </Stack>
  );
}

function OneGate({ task, gate, number, check }: { task: Task; gate: Gate; number: number; check: Check }) {
  const { t, format, locale } = useWords();
  const { evidence, needs, opens_on, checked_at, state } = gate;
  const answer = (met: boolean) => ({ task_id: task.id, answers: [{ gate_id: gate.id, met }] });
  const when = [
    ...(opens_on === null || state === 'met'
      ? []
      : [t('brief.gates.opens', { day: format.day(noonOf(opens_on)) })]),
    ...(checked_at === null ? [] : [t('brief.gates.checked', { at: format.dateTime(checked_at) })]),
  ];
  return (
    <Stack gap={8} anchor={`gate-${number}`} label={gate.says}>
      <Row align="start">
        <Col gap={0} grow>
          <Strong>{gate.says}</Strong>
        </Col>
        <Chip state={gateLooks[state]}>{stateWord(locale, 'tasks.gates', state)}</Chip>
      </Row>
      {evidence === null ? null : (
        <Text size="control" tone="dim">
          {evidence}
        </Text>
      )}
      {needs === '' || state === 'met' ? null : (
        <Text size="control" tone="dim">
          {needs}
        </Text>
      )}
      {when.length === 0 ? null : (
        <Text size="small" tone="faint">
          {when.join(' · ')}
        </Text>
      )}
      {!isOpen(task) ? null : isYours(gate) ? (
        <Row wrap>
          {state === 'met' ? null : (
            <ActButton
              act={check}
              input={answer(true)}
              label={t('brief.gates.yes')}
              name={`${t('brief.gates.yes')}: ${gate.says}`}
              icon="check"
              size="small"
              anchor={`gate-met-${number}`}
              elsewhere
            />
          )}
          {state === 'not_met' ? null : (
            <ActButton
              act={check}
              input={answer(false)}
              label={t('brief.gates.no')}
              name={`${t('brief.gates.no')}: ${gate.says}`}
              kind="ghost"
              size="small"
              anchor={`gate-not-met-${number}`}
              elsewhere
            />
          )}
        </Row>
      ) : wantsTag(gate) ? (
        <TagField task={task} gate={gate} check={check} />
      ) : null}
    </Stack>
  );
}

export function Gates({ task, named }: { task: Task; named: readonly string[] }) {
  const { t, format } = useWords();
  const check = useAct('task.gate_check', { refresh: taskReads });
  const { gates, gates_checked_at } = task;
  const met = gates.filter(({ state }) => state === 'met').length;
  return (
    <Card
      title={t('brief.gates.title')}
      level={2}
      actions={
        gates.length === 0 ? null : (
          <Chip state={met === gates.length ? 'fair' : 'watch'}>
            {t('brief.gates.met', { met, all: gates.length })}
          </Chip>
        )
      }
      footer={
        gates.length === 0 ? undefined : (
          <Stack gap={8} grow>
            <Text size="small" tone="dim">
              {t('brief.gates.about')}
            </Text>
            <Row wrap>
              {isOpen(task) ? (
                <ActButton
                  act={check}
                  input={{ task_id: task.id }}
                  label={t('brief.gates.again')}
                  icon="refresh"
                  size="small"
                  anchor="check-gates"
                  elsewhere
                />
              ) : null}
              <Text size="small" tone="faint">
                {gates_checked_at === null
                  ? t('brief.gates.never')
                  : t('brief.gates.checked', { at: format.dateTime(gates_checked_at) })}
              </Text>
            </Row>
            <ActAnswer act={check} label={t('brief.gates.again')} done={t('brief.gates.checked_now')} />
            {named.length === 0 ? null : (
              <Stack gap={4}>
                <Strong>{t('brief.gates.brief')}</Strong>
                {named.map((one) => (
                  <Text key={one} size="small">
                    {one}
                  </Text>
                ))}
              </Stack>
            )}
          </Stack>
        )
      }
    >
      {gates.length === 0 ? (
        <Text>{t('brief.gates.none')}</Text>
      ) : (
        <Cols min={280} gap={24}>
          {gates.map((gate, at) => (
            <OneGate key={gate.id} task={task} gate={gate} number={at + 1} check={check} />
          ))}
        </Cols>
      )}
    </Card>
  );
}
