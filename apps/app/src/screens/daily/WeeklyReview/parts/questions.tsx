/** 5. The open questions about facts, with the drafts that went on without the claim. */
import { stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Announce,
  Button,
  Card,
  Col,
  Cols,
  Empty,
  Field,
  Input,
  Radios,
  Row,
  SectionHead,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { ProductName, refresh, slash, useProductOf, type Week } from './week.tsx';

const { useRead, useForm, useGo } = screenHooks('WeeklyReview');

type Question = Extract<Week['questions'][number], { what: 'question' }>;

/** When it was asked and where, which the profile of the product says. */
function Asked({ one, productId }: { one: Question; productId: string }) {
  const { t, format } = useWords();
  const read = useRead('product.profile_get', { product_id: productId }, { events: ['product.*'] });
  if (read.state !== 'ready') return null;
  const known = read.data.open_questions.find(({ id }) => id === one.id);
  const said = [
    ...(known?.place == null ? [] : [known.place]),
    ...(known?.asked_at == null
      ? []
      : [t('weeklyReview.questions.asked', { at: format.dateTime(known.asked_at) })]),
  ];
  return said.length === 0 ? null : (
    <Text size="small" tone="dim">
      {said.join(slash)}
    </Text>
  );
}

function Answer({ one, productId, onDone }: { one: Question; productId: string; onDone: () => void }) {
  const { t } = useWords();
  const form = useForm('product.question_answer', {
    initial: { product_id: productId, question_id: one.id, answer: '' },
    refresh: [...refresh, 'product.profile_get'],
    onDone,
  });
  const answer = form.field('answer');
  const fact = form.field('fact');
  const label = t('weeklyReview.questions.answer');
  return (
    <Stack gap={12}>
      {one.choices.length > 0 ? (
        <Field label={label} error={answer.error} group>
          <Radios
            value={answer.value ?? ''}
            onChange={answer.onChange}
            options={one.choices.map((choice) => ({ value: choice, label: choice }))}
            anchor={`answer-${one.id}`}
          />
        </Field>
      ) : (
        <Field label={label} error={answer.error}>
          <Textarea
            value={answer.value ?? ''}
            onChange={answer.onChange}
            rows={2}
            maxLength={4000}
            anchor={`answer-${one.id}`}
          />
        </Field>
      )}
      <Field
        label={t('weeklyReview.questions.fact')}
        hint={t('weeklyReview.questions.fact_hint')}
        error={fact.error}
      >
        <Input
          value={fact.value ?? ''}
          onChange={(typed) => fact.onChange(typed === '' ? undefined : typed)}
          maxLength={1000}
          anchor={`fact-${one.id}`}
        />
      </Field>
      <ActButton
        form={form}
        label={t('weeklyReview.questions.send')}
        name={t('weeklyReview.questions.send_name', { name: one.title })}
        icon="check"
        size="small"
        anchor={`send-${one.id}`}
        disabled={(answer.value ?? '').trim() === ''}
      />
    </Stack>
  );
}

function One({ one, onDone }: { one: Question; onDone: () => void }) {
  const { t, format } = useWords();
  const go = useGo();
  const product = useProductOf()(one.product_id);
  return (
    <Card
      title={one.title}
      anchor={`question-${one.id}`}
      actions={
        product === undefined ? null : (
          <Button
            label={t('weeklyReview.questions.sheet')}
            name={t('weeklyReview.questions.sheet_name', { name: product.name })}
            size="small"
            kind="ghost"
            href={go.to('ProductProfile', { product: product.key })}
          />
        )
      }
    >
      <Stack gap={12}>
        <Col gap={4}>
          <Row wrap>
            <ProductName id={one.product_id} />
            {one.product_id === null ? null : <Asked one={one} productId={one.product_id} />}
          </Row>
          {one.claim === null ? null : <Text>{t('weeklyReview.questions.claim', { claim: one.claim })}</Text>}
          {one.went_on ? (
            <Text>{t('weeklyReview.questions.went_on')}</Text>
          ) : one.answer_by === null ? null : (
            <Text>{t('weeklyReview.questions.until', { at: format.dateTime(one.answer_by) })}</Text>
          )}
        </Col>
        {one.drafts.length === 0 ? null : (
          <Col gap={4}>
            <Text weight={600}>{t('weeklyReview.questions.drafts', { count: one.drafts.length })}</Text>
            <Text>{format.list(one.drafts.map(({ title }) => title))}</Text>
          </Col>
        )}
        {one.product_id === null ? null : <Answer one={one} productId={one.product_id} onDone={onDone} />}
      </Stack>
    </Card>
  );
}

export function Questions({ week }: { week: Week }) {
  const { t, format, locale } = useWords();
  // The question goes with its answer, so what was done is said here.
  const [isAnswered, setAnswered] = useState(false);
  const those = week.questions.filter((one): one is Question => one.what === 'question');
  const outsideLessons = week.outside_lessons;
  const rollbackTasks = week.rollback_tasks;
  const isEmpty = those.length === 0 && outsideLessons.length === 0 && rollbackTasks.length === 0;
  const title = t('weeklyReview.questions.title');
  return (
    <Stack gap={12}>
      <SectionHead title={title} index="05" />
      <Announce>
        {isAnswered ? <Text weight={600}>{t('weeklyReview.questions.answered')}</Text> : null}
      </Announce>
      {isEmpty ? (
        <Card label={title}>
          <Empty icon="check">{t('weeklyReview.questions.none')}</Empty>
        </Card>
      ) : (
        <Stack gap={12}>
          {those.length === 0 ? null : (
            <>
              <Text tone="dim">{t('weeklyReview.questions.about')}</Text>
              <Cols min={340}>
                {those.map((one) => (
                  <One key={one.id} one={one} onDone={() => setAnswered(true)} />
                ))}
              </Cols>
            </>
          )}
          {outsideLessons.length === 0 ? null : (
            <Card title={t('weeklyReview.questions.outside_title')} anchor="outside-lessons">
              <Stack gap={8}>
                {outsideLessons.map((lesson) => (
                  <Col key={lesson.id} gap={2}>
                    <Text weight={600}>{lesson.statement}</Text>
                    {lesson.source === null ? null : (
                      <Text size="small" tone="dim">
                        {t('weeklyReview.questions.outside_source', { source: lesson.source })}
                      </Text>
                    )}
                    {lesson.answer_by === null ? null : (
                      <Text size="small" tone="dim">
                        {t('weeklyReview.questions.outside_until', {
                          at: format.dateTime(lesson.answer_by),
                        })}
                      </Text>
                    )}
                  </Col>
                ))}
              </Stack>
            </Card>
          )}
          {rollbackTasks.length === 0 ? null : (
            <Card title={t('weeklyReview.questions.rollback_title')} anchor="rollback-tasks">
              <Stack gap={8}>
                {rollbackTasks.map((task) => (
                  <Col key={task.id} gap={2}>
                    <Text weight={600}>{task.title}</Text>
                    <Text size="small" tone="dim">
                      {`${stateWord(locale, 'tasks', task.state)} · ${format.day(task.due_date)}`}
                    </Text>
                  </Col>
                ))}
              </Stack>
            </Card>
          )}
        </Stack>
      )}
    </Stack>
  );
}
