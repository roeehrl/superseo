/** What a person says about a task: that it is posted or done, that it is left out, when to come back, or a change. */
import { ActButton } from '@superseo/screens/answer';
import type { InputOf } from '@superseo/screens/define';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import { DateInput, Field, Input, Modal, Radios, Select, Stack, Text, Textarea } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { type OtherOf, refresh, type Task } from './today.ts';

const { useForm, useAct } = screenHooks('Main');

const least = 3;

export type Asked =
  | { readonly what: 'posted' | 'skip' | 'remind' | 'done' | 'change' | 'cancel'; readonly task: Task }
  | { readonly what: 'answer'; readonly question: OtherOf<'question'>; readonly product_id: string }
  | { readonly what: 'add' };

export interface AskProps {
  readonly asked: Asked;
  readonly products: readonly Product[];
  /** The product that the page shows alone. */
  readonly product: Product | undefined;
  readonly today: string;
  readonly onClose: () => void;
  /** What it says once it is done. A task that was left out can be taken back. */
  readonly onDone: (says: string, reopen?: Task) => void;
}

const titles = {
  posted: 'main.ask.posted',
  skip: 'main.ask.skip',
  remind: 'main.ask.remind',
  done: 'main.ask.done',
  change: 'main.ask.change',
  cancel: 'main.ask.cancel',
  answer: 'main.ask.answer',
  add: 'main.ask.add',
} as const satisfies Record<Asked['what'], string>;

export function Ask(props: AskProps) {
  const { t } = useWords();
  const { words } = useEngine();
  const { asked, onClose } = props;
  useHold('dialog', true);
  return (
    <Modal
      open
      size={asked.what === 'add' ? 'medium' : 'small'}
      title={t(titles[asked.what])}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="ask"
    >
      <Stack>
        {'task' in asked ? <Text weight={600}>{asked.task.title}</Text> : null}
        <Inside {...props} />
      </Stack>
    </Modal>
  );
}

function Inside(props: AskProps): ReactNode {
  const { asked } = props;
  switch (asked.what) {
    case 'posted':
      return <Posted {...props} task={asked.task} />;
    case 'skip':
      return <Skip {...props} task={asked.task} />;
    case 'cancel':
      return <Cancel {...props} task={asked.task} />;
    case 'remind':
      return <Remind {...props} task={asked.task} />;
    case 'done':
      return <Done {...props} task={asked.task} />;
    case 'change':
      return <Change {...props} task={asked.task} />;
    case 'answer':
      return <Answer {...props} question={asked.question} product_id={asked.product_id} />;
    case 'add':
      return <Add {...props} />;
  }
}

type Of = Pick<AskProps, 'onDone' | 'today'> & { readonly task: Task };

/** The address of the post. The answer names the limits that it went over, and the tasks that wait now. */
function Posted({ task, onDone }: Of) {
  const { t, format } = useWords();
  const form = useForm('placement.record', {
    record: task.id,
    initial: { url: '', task_id: task.id },
    refresh: [...refresh, 'placement.list'],
    onDone: ({ over_pace, tasks_held }) =>
      onDone(
        [
          t('main.done.posted'),
          ...over_pace.map(({ says }) => says),
          ...(tasks_held === 0 ? [] : [t('main.done.held', { count: tasks_held })]),
        ].join(' '),
      ),
  });
  const url = form.field('url');
  const isAddress = /^https?:\/\/\S+$/.test((url.value ?? '').trim());
  return (
    <>
      {task.pace_left === null ? null : (
        <Text size="small" tone="dim">
          {t('main.pace.today', { room: format.number(task.pace_left.account_today) })}
        </Text>
      )}
      <Field label={t('main.ask.url')} hint={t('main.ask.url_about')} error={url.error}>
        <Input
          type="url"
          value={url.value ?? ''}
          onChange={(text) => url.onChange(text.trim())}
          anchor="ask-url"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.posted')}
        kind="ink"
        anchor="ask-act"
        disabled={!isAddress}
        reason={isAddress ? undefined : t('main.ask.needs_url')}
      />
    </>
  );
}

function Skip({ task, onDone }: Of) {
  const { t } = useWords();
  const form = useForm('task.skip', {
    record: task.id,
    initial: { task_id: task.id, reason: '' },
    refresh: [...refresh],
    onDone: () => onDone(t('main.done.skipped', { title: task.title }), task),
  });
  const reason = form.field('reason');
  const isReady = (reason.value ?? '').trim().length >= least;
  return (
    <>
      <Field label={t('main.ask.reason')} hint={t('main.ask.reason_about')} error={reason.error}>
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={3}
          maxLength={1000}
          anchor="ask-reason"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.skip')}
        kind="ink"
        anchor="ask-act"
        disabled={!isReady}
        reason={isReady ? undefined : t('main.ask.needs_reason')}
      />
    </>
  );
}

function Cancel({ task, onDone }: Of) {
  const { t } = useWords();
  const form = useForm('task.cancel', {
    record: task.id,
    initial: { task_id: task.id, reason: '' },
    refresh: [...refresh],
    onDone: () => onDone(t('main.done.cancelled', { title: task.title })),
  });
  const reason = form.field('reason');
  const isReady = (reason.value ?? '').trim().length >= least;
  return (
    <>
      <Text size="small" tone="dim">
        {t('main.ask.cancel_about')}
      </Text>
      <Field label={t('main.ask.reason')} hint={t('main.ask.reason_about')} error={reason.error}>
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={3}
          maxLength={1000}
          anchor="ask-reason"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.cancel')}
        kind="danger"
        anchor="ask-act"
        disabled={!isReady}
        reason={isReady ? undefined : t('main.ask.needs_reason')}
      />
    </>
  );
}

const hourMs = 3_600_000;
const later = ['hour', 'evening', 'day', 'week'] as const;
const hoursTo = { hour: 1, evening: 4, day: 24, week: 168 } as const satisfies Record<
  (typeof later)[number],
  number
>;
const laterWords = {
  hour: 'main.later.hour',
  evening: 'main.later.evening',
  day: 'main.later.day',
  week: 'main.later.week',
} as const satisfies Record<(typeof later)[number], string>;

function Remind({ task, onDone }: Of) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const [chosen, setChosen] = useState<(typeof later)[number]>('hour');
  // The moment is read once, so that what is shown is what is sent.
  const [now] = useState(() => clock.now().getTime());
  const until = (word: (typeof later)[number]) => new Date(now + hoursTo[word] * hourMs).toISOString();
  const act = useAct('task.snooze', {
    refresh: [...refresh],
    onDone: ({ remind_at }) =>
      onDone(t('main.done.reminds', { at: format.dateTime(remind_at ?? until(chosen)) })),
  });
  return (
    <>
      <Field label={t('main.ask.until')}>
        <Radios
          value={chosen}
          onChange={setChosen}
          options={later.map((word) => ({
            value: word,
            label: t(laterWords[word]),
            hint: format.dateTime(until(word)),
          }))}
          anchor="ask-until"
        />
      </Field>
      <ActButton
        act={act}
        input={{ task_id: task.id, until: until(chosen) }}
        label={t('main.act.remind')}
        kind="ink"
        anchor="ask-act"
      />
    </>
  );
}

type Proof = InputOf<'main', 'task.complete'>['proof'];

/** `12: good first issue, docs` on each line, as the maintainer accepts the list. */
function labelsOf(text: string): Proof {
  const issues = text.split('\n').flatMap((line) => {
    const found = /^\s*#?(\d+)\s*:\s*(.+)$/.exec(line);
    if (found === null) return [];
    const [, number, labels = ''] = found;
    return [
      {
        number: Number(number),
        add: labels
          .split(',')
          .map((one) => one.trim())
          .filter((one) => one !== ''),
      },
    ];
  });
  return issues.length === 0 ? undefined : { issues };
}

/** That it is done, with what the task asks for: the day of a start, the accepted labels, or words. */
function Done({ task, today, onDone }: Of) {
  const { t } = useWords();
  const [text, setText] = useState('');
  const [day, setDay] = useState(today);
  const act = useAct('task.complete', {
    refresh: [...refresh],
    onDone: () => onDone(t('main.done.done', { title: task.title })),
  });
  const isStart = task.kind === 'stores.listing_experiment';
  const isLabels = task.kind === 'oss.first_issues';
  const words: Proof = text.trim() === '' ? undefined : { answer: text.trim() };
  // An experiment that was started by hand has a day. Any other step of it is told in words.
  const proof: Proof = isStart && day !== '' ? { started_on: day } : isLabels ? labelsOf(text) : words;
  const isAsked = isStart || isLabels || task.kind === 'outreach.list_review';
  const isReady = !isAsked || proof !== undefined;
  return (
    <>
      {isStart ? (
        <Field label={t('main.ask.started_on')} hint={t('main.ask.started_on_about')}>
          <DateInput value={day} onChange={setDay} max={today} anchor="ask-day" />
        </Field>
      ) : null}
      {isStart && day !== '' ? null : (
        <Field
          label={t(isLabels ? 'main.ask.labels' : 'main.ask.found')}
          hint={t(
            isLabels ? 'main.ask.labels_about' : isAsked ? 'main.ask.found_asked' : 'main.ask.found_about',
          )}
        >
          <Textarea value={text} onChange={setText} rows={3} maxLength={4000} anchor="ask-found" />
        </Field>
      )}
      <ActButton
        act={act}
        input={{ task_id: task.id, ...(proof === undefined ? {} : { proof }) }}
        label={t('main.act.done')}
        kind="ink"
        anchor="ask-act"
        disabled={!isReady}
        reason={isReady ? undefined : t('main.ask.incomplete')}
      />
    </>
  );
}

/** Its day, its time and a note. */
function Change({ task, today, onDone }: Of) {
  const { t } = useWords();
  const form = useForm('task.update', {
    record: task.id,
    initial: { task_id: task.id, due_date: task.due_date, due_time: task.due_time },
    refresh: [...refresh],
    onDone: () => onDone(t('main.done.changed', { title: task.title })),
  });
  const date = form.field('due_date');
  const time = form.field('due_time');
  const reason = form.field('reason');
  const note = form.field('note');
  return (
    <>
      <Field label={t('main.ask.day')} error={date.error}>
        <DateInput value={date.value ?? ''} onChange={date.onChange} min={today} anchor="ask-day" />
      </Field>
      <Field label={t('main.ask.time')} hint={t('main.ask.time_about')} error={time.error}>
        <DateInput
          kind="time"
          value={time.value ?? ''}
          onChange={(value) => time.onChange(value === '' ? null : value)}
          anchor="ask-time"
        />
      </Field>
      <Field label={t('main.ask.why')} error={reason.error}>
        <Input
          value={reason.value ?? ''}
          onChange={(text) => reason.onChange(text === '' ? undefined : text)}
          maxLength={1000}
          anchor="ask-reason"
        />
      </Field>
      <Field label={t('main.ask.note')} error={note.error}>
        <Textarea
          value={note.value ?? ''}
          onChange={(text) => note.onChange(text === '' ? undefined : text)}
          rows={2}
          maxLength={4000}
          anchor="ask-note"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.save')}
        kind="ink"
        anchor="ask-act"
        disabled={!form.isDirty}
        reason={form.isDirty ? undefined : t('main.ask.unchanged')}
      />
    </>
  );
}

/** One of its choices or the person's own words, and what a draft may say from now on. */
function Answer({
  question,
  product_id,
  onDone,
}: Pick<AskProps, 'onDone'> & { question: OtherOf<'question'>; product_id: string }) {
  const { t } = useWords();
  const form = useForm('product.question_answer', {
    record: question.id,
    initial: { product_id, question_id: question.id, answer: '' },
    refresh: [...refresh],
    onDone: ({ fact }) => onDone(t(fact === null ? 'main.done.answered' : 'main.done.answered_fact')),
  });
  const answer = form.field('answer');
  const fact = form.field('fact');
  const given = answer.value ?? '';
  return (
    <>
      <Text weight={600}>{question.title}</Text>
      {question.claim === null ? null : (
        <Text size="small" tone="dim">
          {t('main.question.claim', { claim: question.claim })}
        </Text>
      )}
      {question.choices.length === 0 ? null : (
        <Field label={t('main.ask.choices')}>
          <Radios
            value={question.choices.includes(given) ? given : ''}
            onChange={answer.onChange}
            options={question.choices.map((value) => ({ value, label: value }))}
            anchor="ask-choices"
          />
        </Field>
      )}
      <Field label={t('main.ask.own_words')} error={answer.error}>
        <Textarea value={given} onChange={answer.onChange} rows={2} maxLength={4000} anchor="ask-answer" />
      </Field>
      <Field label={t('main.ask.fact')} hint={t('main.ask.fact_about')} error={fact.error}>
        <Input
          value={fact.value ?? ''}
          onChange={(text) => fact.onChange(text === '' ? undefined : text)}
          maxLength={1000}
          anchor="ask-fact"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.answer')}
        kind="ink"
        anchor="ask-act"
        disabled={given.trim() === ''}
        reason={given.trim() === '' ? t('main.ask.needs_answer') : undefined}
      />
    </>
  );
}

const groups = ['platform', 'approve', 'post_by_hand', 'unblock'] as const;
const groupWords = {
  platform: 'main.ask.group.platform',
  approve: 'main.ask.group.approve',
  post_by_hand: 'main.ask.group.post_by_hand',
  unblock: 'main.ask.group.unblock',
} as const satisfies Record<(typeof groups)[number], string>;

/** A task of the person's own, for the platform to take up on its day or for a person. */
function Add({ products, product, today, onDone }: AskProps) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('task.create', {
    initial: {
      product_id: product?.id ?? products[0]?.id ?? '',
      title: '',
      why: '',
      due_date: today,
      kind: 'other',
    },
    refresh: [...refresh],
    onDone: ({ title }) => onDone(t('main.done.added', { title })),
  });
  const of = form.field('product_id');
  const title = form.field('title');
  const why = form.field('why');
  const date = form.field('due_date');
  const group = form.field('group');
  const isReady = (title.value ?? '').trim() !== '' && (why.value ?? '').trim() !== '';
  return (
    <>
      <Field label={t('main.ask.product')} error={of.error}>
        <Select
          closeLabel={words('answer.close')}
          value={of.value ?? ''}
          onChange={of.onChange}
          options={products.map(({ id, name }) => ({ value: id, label: name }))}
          anchor="ask-product"
        />
      </Field>
      <Field label={t('main.ask.title')} error={title.error}>
        <Input value={title.value ?? ''} onChange={title.onChange} maxLength={300} anchor="ask-title" />
      </Field>
      <Field label={t('main.ask.why_worth')} error={why.error}>
        <Textarea
          value={why.value ?? ''}
          onChange={why.onChange}
          rows={3}
          maxLength={4000}
          anchor="ask-reason"
        />
      </Field>
      <Field label={t('main.ask.day')} error={date.error}>
        <DateInput value={date.value ?? ''} onChange={date.onChange} min={today} anchor="ask-day" />
      </Field>
      <Field label={t('main.ask.group')} error={group.error}>
        <Radios
          value={group.value ?? 'platform'}
          onChange={(value) => group.onChange(value === 'platform' ? undefined : value)}
          options={groups.map((value) => ({ value, label: t(groupWords[value]) }))}
          anchor="ask-group"
        />
      </Field>
      <ActButton
        form={form}
        label={t('main.act.add')}
        kind="ink"
        anchor="ask-act"
        disabled={!isReady}
        reason={isReady ? undefined : t('main.ask.incomplete')}
      />
    </>
  );
}
