/**
 * What the Learner or the supervisor still asks about a product, and the answer. No draft waits for one: drafts go
 * without the claim until it is answered (28 section 4). Two pages show it, and each brings its words.
 */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import { Badge, Button, Card, Empty, Field, List, ListRow, Radios, Stack, Text } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { Asking, separator, WordsInput } from './shared.tsx';

const { useForm } = screenHooks('ProductOverview');

export type Question = DataOf<'main', 'product.profile_get'>['open_questions'][number];

export interface QuestionWords {
  readonly title: string;
  readonly none: string;
  readonly answer: string;
  readonly answerOne: (question: string) => string;
  readonly claim: (claim: string) => string;
  /** Drafts go on without it then. */
  readonly until: (at: string) => string;
  readonly wentOn: string;
  readonly choices: string;
  readonly own: string;
  readonly fact: string;
  readonly factAbout: string;
  readonly send: string;
  readonly needed: string;
  readonly answered: string;
  readonly answeredFact: string;
}

function Answer({
  product_id,
  question,
  words,
  onClose,
  onDone,
}: {
  product_id: string;
  question: Question;
  words: QuestionWords;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const form = useForm('product.question_answer', {
    record: question.id,
    initial: { product_id, question_id: question.id, answer: '' },
    refresh: ['product.profile_get', 'product.get', 'product.list', 'fact.list'],
    onDone: ({ fact }) => onDone(fact === null ? words.answered : words.answeredFact),
  });
  const answer = form.field('answer');
  const given = answer.value ?? '';
  const isEmpty = given.trim() === '';
  return (
    <Asking
      title={question.question}
      onClose={onClose}
      about={question.claim === null ? undefined : words.claim(question.claim)}
      anchor="answer"
      footer={
        <ActButton
          form={form}
          label={words.send}
          kind="ink"
          anchor="answer-send"
          disabled={isEmpty}
          reason={isEmpty ? words.needed : undefined}
        />
      }
    >
      {question.choices.length === 0 ? null : (
        <Field label={words.choices} group>
          <Radios
            value={question.choices.includes(given) ? given : null}
            onChange={answer.onChange}
            options={question.choices.map((value) => ({ value, label: value }))}
            anchor="answer-choices"
          />
        </Field>
      )}
      <WordsInput field={answer} label={words.own} rows={2} maxLength={4000} anchor="answer-words" />
      <WordsInput
        field={{
          ...form.field('fact'),
          onChange: (text) => form.set({ fact: text === '' ? undefined : text }),
        }}
        label={words.fact}
        hint={words.factAbout}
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
  words,
  onDone,
  children,
}: {
  product_id: string;
  questions: readonly Question[];
  /** Those of the open version that have their answer. */
  answered?: readonly { readonly question: Question; readonly says: string }[];
  /** The passages that made it ask, by the name of the question. */
  outside: readonly OutsideText[];
  words: QuestionWords;
  onDone: (says: string) => void;
  children?: ReactNode;
}) {
  const { format } = useWords();
  const [open, setOpen] = useState<Question | null>(null);
  /** The passage, with its address alone: which question it belongs to is seen from its place. */
  const passageOf = (id: string): OutsideText | undefined => {
    const before = `question ${id}, `;
    const found = outside.find(({ source }) => source.startsWith(before));
    return found === undefined ? undefined : { ...found, source: found.source.slice(before.length) };
  };
  const count = questions.length + answered.length;
  return (
    <Card
      title={words.title}
      level={2}
      body="flush"
      anchor="questions"
      actions={questions.length === 0 ? undefined : <Badge>{format.number(questions.length)}</Badge>}
      footer={children}
    >
      {count === 0 ? (
        <Empty icon="check">{words.none}</Empty>
      ) : (
        <List label={words.title}>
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
                    label={words.answer}
                    name={words.answerOne(question.question)}
                    size="small"
                    anchor={`answer-${question.id}`}
                    onPress={() => setOpen(question)}
                  />
                }
              >
                <Stack gap={4}>
                  <Text size="small" tone="dim">
                    {[
                      ...(question.claim === null ? [] : [words.claim(question.claim)]),
                      ...(question.state === 'went_on'
                        ? [words.wentOn]
                        : question.answer_by === null
                          ? []
                          : [words.until(format.dateTime(question.answer_by))]),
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
          words={words}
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
