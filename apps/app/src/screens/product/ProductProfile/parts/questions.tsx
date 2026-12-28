/**
 * What the Learner or the supervisor still asks about a product, and the answer. Owned by ProductProfile so
 * `product.question_answer` runs through ProductProfile's own screenHooks guard.
 */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import { Badge, Button, Card, Empty, Field, List, ListRow, Radios, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { Asking, separator, WordsInput } from '../../ProductOverview/parts/shared.tsx';

const { useForm } = screenHooks('ProductProfile');

export type Question = DataOf<'main', 'product.profile_get'>['open_questions'][number];

function Answer({
  product_id,
  question,
  onClose,
  onDone,
}: {
  product_id: string;
  question: Question;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('product.question_answer', {
    record: question.id,
    initial: { product_id, question_id: question.id, answer: '' },
    refresh: ['product.profile_get', 'fact.list'],
    onDone: ({ fact }) =>
      onDone(t(fact === null ? 'productProfile.question.answered' : 'productProfile.question.answered_fact')),
  });
  const answer = form.field('answer');
  const given = answer.value ?? '';
  const isEmpty = given.trim() === '';
  return (
    <Asking
      title={question.question}
      onClose={onClose}
      about={
        question.claim === null ? undefined : t('productProfile.question.claim', { claim: question.claim })
      }
      anchor="answer"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.question.send')}
          kind="ink"
          anchor="answer-send"
          disabled={isEmpty}
          reason={isEmpty ? t('productProfile.question.needed') : undefined}
        />
      }
    >
      {question.choices.length === 0 ? null : (
        <Field label={t('productProfile.question.choices')} group>
          <Radios
            value={question.choices.includes(given) ? given : null}
            onChange={answer.onChange}
            options={question.choices.map((value) => ({ value, label: value }))}
            anchor="answer-choices"
          />
        </Field>
      )}
      <WordsInput
        field={answer}
        label={t('productProfile.question.own')}
        rows={2}
        maxLength={4000}
        anchor="answer-words"
      />
      <WordsInput
        field={{
          ...form.field('fact'),
          onChange: (text) => form.set({ fact: text === '' ? undefined : text }),
        }}
        label={t('productProfile.question.fact')}
        hint={t('productProfile.question.fact_about')}
        maxLength={1000}
        anchor="answer-fact"
      />
    </Asking>
  );
}

export function Questions({
  product_id,
  questions,
  answered = [],
  outside,
  isArchived = false,
  onDone,
  children,
}: {
  product_id: string;
  questions: readonly Question[];
  /** Those of the open version that have their answer. */
  answered?: readonly { readonly question: Question; readonly says: string }[];
  /** The passages that made it ask, by the name of the question. */
  outside: readonly OutsideText[];
  isArchived?: boolean;
  onDone: (says: string) => void;
  children?: ReactNode;
}) {
  const { t, format } = useWords();
  const [open, setOpen] = useState<Question | null>(null);
  const passageOf = (id: string): OutsideText | undefined => {
    const before = `question ${id}, `;
    const found = outside.find(({ source }) => source.startsWith(before));
    return found === undefined ? undefined : { ...found, source: found.source.slice(before.length) };
  };
  const count = questions.length + answered.length;
  const title = t('productProfile.question.title');
  return (
    <Card
      title={title}
      level={2}
      body="flush"
      anchor="questions"
      actions={questions.length === 0 ? undefined : <Badge>{format.number(questions.length)}</Badge>}
      footer={children}
    >
      {count === 0 ? (
        <Empty icon="check">{t('productProfile.question.none')}</Empty>
      ) : (
        <List label={title}>
          {questions.map((question, at) => {
            const passage = passageOf(question.id);
            return (
              <ListRow
                key={question.id}
                title={question.question}
                anchor={`question-${question.id}`}
                top
                last={at === count - 1}
                trail={
                  <Button
                    label={t('productProfile.question.answer')}
                    name={t('productProfile.question.answer_one', { question: question.question })}
                    size="small"
                    disabled={isArchived}
                    reason={isArchived ? t('productProfile.archived.about') : undefined}
                    anchor={`answer-${question.id}`}
                    onPress={() => setOpen(question)}
                  />
                }
              >
                <Stack gap={4}>
                  <Text size="small" tone="dim">
                    {[
                      ...(question.claim === null
                        ? []
                        : [t('productProfile.question.claim', { claim: question.claim })]),
                      ...(question.state === 'went_on'
                        ? [t('productProfile.question.went_on')]
                        : question.answer_by === null
                          ? []
                          : [
                              t('productProfile.question.until', { at: format.dateTime(question.answer_by) }),
                            ]),
                    ].join(' ')}
                  </Text>
                  {passage === undefined ? null : <Outside text={passage} />}
                </Stack>
              </ListRow>
            );
          })}
          {answered.map(({ question, says }, at) => (
            <ListRow
              key={question.id}
              title={question.question}
              anchor={`question-${question.id}`}
              last={at === answered.length - 1}
              meta={
                <Text size="small" tone="dim">
                  {[says, question.answer ?? ''].filter((one) => one !== '').join(separator)}
                </Text>
              }
            />
          ))}
        </List>
      )}
      {open === null ? null : (
        <Answer
          product_id={product_id}
          question={open}
          onClose={() => setOpen(null)}
          onDone={(says) => {
            setOpen(null);
            onDone(says);
          }}
        />
      )}
    </Card>
  );
}
