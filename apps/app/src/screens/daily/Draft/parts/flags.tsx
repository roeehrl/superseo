/** What a check stopped on, and the ways on from there. Chapter 18a section 8.4, chapter 23 section 2. */
import { checkWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { type Act, useWhyNot } from '@superseo/screens/data';
import {
  type DataOf,
  type InputOf,
  screenHooks,
  useEngine,
  useHold,
  useWords,
} from '@superseo/screens/define';
import {
  Button,
  Col,
  Cols,
  Field,
  Flagged,
  Input,
  Modal,
  Note,
  Panel,
  Row,
  Stack,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { type Draft, draftReads, type Found, isClosed, newestOf, type Version, without } from './draft.ts';

const { useForm } = screenHooks('Draft');

function AcceptFlag({ version, found }: { version: Version; found: Found }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [isOpen, setOpen] = useState(false);
  const whyNot = useWhyNot('draft.check_override');
  const { check, problem } = found;
  const form = useForm('draft.check_override', {
    initial: { draft_version_id: version.id, check: check.key, flag_id: problem.id ?? '', reason: '' },
    refresh: draftReads,
    onDone: () => setOpen(false),
  });
  const reason = form.field('reason');
  const label = t('draft.flag.accept');
  // The question of the act takes its place, so that one dialog is open at a time.
  const isShown = isOpen && form.act.now.state !== 'asks';
  useHold('dialog', isShown);
  return (
    <Col gap={8}>
      <Text size="small" tone="dim">
        {t('draft.flag.accept_about')}
      </Text>
      <Row>
        <Button
          label={label}
          anchor={`accept-${problem.id}`}
          disabled={whyNot !== null}
          reason={whyNot ?? undefined}
          onPress={() => setOpen(true)}
        />
      </Row>
      <Modal
        open={isShown}
        size="small"
        title={t('draft.accept.title', { number: check.number })}
        lead={problem.words}
        closeLabel={words('answer.close')}
        onClose={() => setOpen(false)}
        footer={
          <ActButton
            form={form}
            elsewhere
            label={label}
            kind="ink"
            anchor="accept-flag"
            disabled={(reason.value ?? '').trim() === ''}
          />
        }
      >
        <Field label={t('draft.accept.reason')} hint={t('draft.accept.hint')} error={reason.error}>
          <Textarea
            value={reason.value ?? ''}
            onChange={reason.onChange}
            rows={3}
            maxLength={2000}
            anchor="accept-reason"
          />
        </Field>
      </Modal>
      <ActAnswer act={form.act} label={label} />
    </Col>
  );
}

type Fact = DataOf<'main', 'fact.propose'>;

/** The page has them: with its row a flag would take the answer away. */
export interface Fixes {
  readonly save: Act<Draft, InputOf<'main', 'draft.save'>>;
  readonly confirm: Act<DataOf<'main', 'fact.confirm'>, { readonly fact_id: string }>;
}

function AddFact({ draft, found, confirm }: { draft: Draft; found: Found; confirm: Fixes['confirm'] }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [isOpen, setOpen] = useState(false);
  const [proposed, setProposed] = useState<Fact | null>(null);
  const whyNot = useWhyNot('fact.propose');
  const form = useForm('fact.propose', {
    record: `${draft.id} ${found.problem.words}`,
    initial: { product_id: draft.product_id, statement: found.problem.words, source: {} },
    onDone: (fact) => {
      setProposed(fact);
      setOpen(false);
      // The yes is a question of its own: a fact counts only once a person confirmed it.
      void confirm.act({ fact_id: fact.id });
    },
  });
  const statement = form.field('statement');
  form.field('source');
  const source = form.values.source ?? {};
  const setSource = (name: 'url' | 'place', text: string) => {
    const { [name]: _, ...rest } = source;
    form.set({ source: text === '' ? rest : { ...rest, [name]: text } });
  };
  const hasSource = (source.url ?? '') !== '' || (source.place ?? '') !== '';
  useHold('dialog', isOpen);
  return (
    <Col gap={8}>
      <Text size="small" tone="dim">
        {t('draft.flag.add_about')}
      </Text>
      {proposed === null ? (
        <Row>
          <Button
            label={t('draft.flag.add')}
            icon="plus"
            anchor="add-fact"
            disabled={whyNot !== null}
            reason={whyNot ?? undefined}
            onPress={() => setOpen(true)}
          />
        </Row>
      ) : (
        <Stack gap={8}>
          <Text size="small">{t('draft.fact.proposed')}</Text>
          <ActButton
            act={confirm}
            input={{ fact_id: proposed.id }}
            label={t('draft.fact.confirm')}
            kind="ink"
            anchor="confirm-fact"
            elsewhere
          />
        </Stack>
      )}
      <Modal
        open={isOpen}
        size="small"
        title={t('draft.fact.title')}
        closeLabel={words('answer.close')}
        onClose={() => setOpen(false)}
        footer={
          <ActButton
            form={form}
            label={t('draft.fact.propose')}
            kind="ink"
            anchor="propose-fact"
            disabled={!hasSource}
            reason={hasSource ? undefined : t('draft.fact.needs_source')}
          />
        }
      >
        <Stack>
          <Field
            label={t('draft.fact.statement')}
            hint={t('draft.fact.statement_hint')}
            error={statement.error}
          >
            <Textarea
              value={statement.value ?? ''}
              onChange={statement.onChange}
              rows={2}
              anchor="fact-statement"
            />
          </Field>
          <Field label={t('draft.fact.url')} error={form.errors['source.url']}>
            <Input
              type="url"
              value={source.url ?? ''}
              onChange={(text) => setSource('url', text)}
              anchor="fact-url"
            />
          </Field>
          <Field
            label={t('draft.fact.place')}
            hint={t('draft.fact.place_hint')}
            error={form.errors['source.place'] ?? form.errors.source}
          >
            <Input
              value={source.place ?? ''}
              onChange={(text) => setSource('place', text)}
              anchor="fact-place"
            />
          </Field>
        </Stack>
      </Modal>
    </Col>
  );
}

const leads = {
  fail: 'draft.flag.stopped',
  warn: 'draft.flag.warned',
  not_run: 'draft.flag.not_run',
} as const;

export function Flag({
  draft,
  version,
  found,
  fixes,
  anchor,
}: {
  draft: Draft;
  version: Version;
  found: Found;
  fixes: Fixes;
  /** Where the phrase is not in the text, the mark goes round this. */
  anchor: string | undefined;
}) {
  const { t, format, locale } = useWords();
  const { check, problem } = found;
  const { accepted, words } = problem;
  const body = version.body ?? '';
  const isOpen = version.id === newestOf(draft)?.id && !isClosed(draft) && accepted === null;
  const canRemove = words.trim() !== '' && body.includes(words) && without(body, words).trim() !== '';
  return (
    <Panel anchor={anchor} label={words === '' ? checkWord(locale, check.key) : words}>
      <Row wrap gap={8}>
        <Text weight={600}>
          {t(leads[problem.level], { number: check.number, check: checkWord(locale, check.key) })}
        </Text>
        {words.trim() === '' ? null : <Flagged>{words}</Flagged>}
      </Row>
      <Text size="small" tone="dim">
        {problem.reason}
      </Text>
      {accepted === null ? null : (
        <Row>
          <Tag icon="shieldok">
            {accepted.by === null
              ? t('draft.flag.accepted_unknown', {
                  at: format.dateTime(accepted.at),
                  reason: accepted.reason,
                })
              : t('draft.flag.accepted', {
                  name: accepted.by.name,
                  at: format.dateTime(accepted.at),
                  reason: accepted.reason,
                })}
          </Tag>
        </Row>
      )}
      {isOpen ? (
        <Cols min={240}>
          {canRemove ? (
            <Col gap={8}>
              <Text size="small" tone="dim">
                {t('draft.flag.remove_about')}
              </Text>
              <ActButton
                act={fixes.save}
                input={{ draft_id: draft.id, body: without(body, words) }}
                label={t('draft.flag.remove')}
                name={`${t('draft.flag.remove')}: ${words}`}
                icon="x"
                kind="ink"
                anchor={`remove-${problem.id ?? check.key}`}
                elsewhere
              />
            </Col>
          ) : null}
          {check.key === 'fact_sheet' && problem.level === 'fail' ? (
            <AddFact draft={draft} found={found} confirm={fixes.confirm} />
          ) : null}
          {problem.can_override &&
          problem.id !== null &&
          (problem.level === 'fail' || problem.level === 'warn') ? (
            <AcceptFlag version={version} found={found} />
          ) : null}
        </Cols>
      ) : null}
      {isOpen && problem.level === 'fail' && !problem.can_override ? (
        <Note title={t('draft.flag.never')} />
      ) : null}
    </Panel>
  );
}
