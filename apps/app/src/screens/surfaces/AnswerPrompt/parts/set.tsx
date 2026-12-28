/** Prompt set list and draft-version management (settled §14 row 10). Chapter 18a section 10.3. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  Link,
  Note,
  Row,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking } from './shared.tsx';

const { useRead, useReadPages, useAct, useForm, useGo } = screenHooks('AnswerPrompt');

type PromptKind = DataOf<'main', 'sample.prompt_list'>['items'][number]['kind'];
type PromptState = DataOf<'main', 'sample.prompt_list'>['items'][number]['state'];

const stateWords = {
  pilot: 'answerPrompt.state.pilot',
  active: 'answerPrompt.state.active',
  retired: 'answerPrompt.state.retired',
} as const satisfies Record<PromptState, string>;

const originWords = {
  search_query: 'answerPrompt.origin.search_query',
  search_console: 'answerPrompt.origin.search_console',
  bing_grounding: 'answerPrompt.origin.bing_grounding',
  ai_query_group: 'answerPrompt.origin.ai_query_group',
  engine_search: 'answerPrompt.origin.engine_search',
  customer_words: 'answerPrompt.origin.customer_words',
  community_question: 'answerPrompt.origin.community_question',
  named_product: 'answerPrompt.origin.named_product',
  person: 'answerPrompt.origin.person',
} as const;

const humanizeOrigin = (raw: string): string => {
  const words = raw.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const kindOptions: readonly PromptKind[] = [
  'best_of',
  'alternative',
  'comparison',
  'how_to',
  'problem',
  'feature',
  'fit',
  'brand',
];

const kindWords = {
  best_of: 'answerPrompt.kind.best_of',
  alternative: 'answerPrompt.kind.alternative',
  comparison: 'answerPrompt.kind.comparison',
  how_to: 'answerPrompt.kind.how_to',
  problem: 'answerPrompt.kind.problem',
  feature: 'answerPrompt.kind.feature',
  fit: 'answerPrompt.kind.fit',
  brand: 'answerPrompt.kind.brand',
} as const;

function AddPromptDialog({
  productId,
  onClose,
  onDone,
}: {
  productId: string;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('sample.prompt_add', {
    initial: {
      product_id: productId,
      text: '',
      need: '',
      kind: 'best_of',
      origin: 'person',
    },
    onDone: () => {
      onDone(t('answerPrompt.set.added'));
      onClose();
    },
  });
  const text = form.field('text');
  const need = form.field('need');
  const kind = form.field('kind');

  return (
    <Asking
      title={t('answerPrompt.set.add_title')}
      closeLabel={t('answerPrompt.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('answerPrompt.cancel')} onPress={onClose} anchor="cancel-add-prompt" />
          <ActButton
            form={form}
            label={t('answerPrompt.set.add_button')}
            kind="ink"
            anchor="submit-add-prompt"
          />
        </>
      }
    >
      <Field label={t('answerPrompt.set.text_field')} error={text.error}>
        <Textarea value={text.value ?? ''} onChange={text.onChange} rows={2} anchor="prompt-text" />
      </Field>
      <Field label={t('answerPrompt.set.need_field')} error={need.error}>
        <Input value={need.value ?? ''} onChange={need.onChange} anchor="prompt-need" />
      </Field>
      <Field label={t('answerPrompt.set.kind_field')} error={kind.error}>
        <Select
          value={kind.value ?? 'best_of'}
          onChange={(next) => kind.onChange(next as PromptKind)}
          options={kindOptions.map((one) => ({ value: one, label: t(kindWords[one]) }))}
          closeLabel={t('answerPrompt.close')}
          anchor="prompt-kind"
        />
      </Field>
    </Asking>
  );
}

export function PromptSetSection({
  productId,
  productKey,
  window,
  sort,
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  window: string;
  sort: string;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('answerPrompt.archived.about') : undefined;
  const go = useGo();
  const [adding, setAdding] = useState(false);

  const setInfo = useRead('sample.set_get', { product_id: productId }, { events: ['round.*', 'decision.*'] });
  const retiringIds = new Set(
    setInfo.state === 'ready' ? (setInfo.data.next?.changes.retired.map(({ id }) => id) ?? []) : [],
  );
  const list = useReadPages(
    'sample.prompt_list',
    {
      product_id: productId,
      window: window as '28d',
      sort: (['most_to_gain', 'share', 'newest', 'text'].includes(sort)
        ? sort
        : 'most_to_gain') as 'most_to_gain',
      limit: 50,
    },
    { events: ['round.*', 'decision.*'] },
  );

  const retireAct = useAct('sample.prompt_retire', {
    refresh: ['sample.prompt_list', 'sample.set_get'],
    onDone: () => onDone(t('answerPrompt.set.retired')),
  });
  const releaseAct = useAct('sample.set_release', {
    refresh: ['sample.set_get', 'sample.prompt_list'],
    onDone: () => onDone(t('answerPrompt.set.released')),
  });
  const undoAct = useAct('decision.undo', {
    refresh: ['sample.set_get', 'sample.prompt_list'],
    onDone: () => onDone(t('answerPrompt.set.undone')),
  });

  return (
    <Card
      level={2}
      title={t('answerPrompt.set.title')}
      note={t('answerPrompt.set.note_no_edit')}
      actions={
        <Button
          label={t('answerPrompt.set.add_button')}
          icon="plus"
          size="small"
          disabled={isArchived}
          reason={archivedReason}
          onPress={() => setAdding(true)}
          anchor="add-prompt"
        />
      }
    >
      <Stack gap={16}>
        <ActAnswer act={retireAct} label={t('answerPrompt.set.retire')} />
        <ActAnswer act={releaseAct} label={t('answerPrompt.set.release', { version: 0 })} />
        <ActAnswer act={undoAct} label={t('answerPrompt.set.undo')} />

        <Reading read={setInfo}>
          {(data) => {
            const next = data.next;
            const current = data.current;
            return (
              <Stack gap={12}>
                {current !== null && current.release.defaulted_at !== null ? (
                  <Note
                    state="watch"
                    title={t('answerPrompt.set.defaulted', {
                      at: format.dateTime(current.release.defaulted_at),
                    })}
                    actions={
                      current.release.can_undo ? (
                        <ActButton
                          act={undoAct}
                          input={{ record_kind: 'prompt_set', record_id: current.id }}
                          label={t('answerPrompt.set.undo')}
                          size="small"
                          disabled={isArchived}
                          reason={archivedReason}
                          elsewhere
                          anchor="undo-set-release"
                        />
                      ) : undefined
                    }
                  />
                ) : null}
                {next !== null ? (
                  <Stack gap={8}>
                    <Note
                      state="sea"
                      anchor="draft-version"
                      title={
                        next.state === 'waiting_release'
                          ? t('answerPrompt.set.draft_waiting_title', { version: next.version })
                          : t('answerPrompt.set.draft_title', { version: next.version })
                      }
                      actions={
                        <Row wrap gap={8}>
                          {next.release.approval_id !== null ? (
                            <Button
                              label={t('answerPrompt.set.open_approval')}
                              size="small"
                              kind="ghost"
                              href={go.to('ApprovalDetail', { approval: next.release.approval_id })}
                              anchor="open-approval-detail"
                            />
                          ) : null}
                          {next.state === 'draft' ? (
                            <ActButton
                              act={releaseAct}
                              input={{ product_id: productId, prompt_set_id: next.id }}
                              label={t('answerPrompt.set.release', { version: next.version })}
                              size="small"
                              kind="ink"
                              disabled={isArchived}
                              reason={archivedReason}
                              elsewhere
                              anchor="release-set"
                            />
                          ) : null}
                        </Row>
                      }
                    >
                      <Stack gap={4}>
                        <Text size="small">
                          {t('answerPrompt.set.draft_summary', {
                            added: format.number(next.changes.added.length),
                            retired: format.number(next.changes.retired.length),
                            cost: format.money(next.changes.cost_change_micros),
                          })}
                        </Text>
                        {next.changes.added.length > 0 ? (
                          <Stack gap={2}>
                            <Text size="small" weight={600}>
                              {t('answerPrompt.set.draft_added')}
                            </Text>
                            {next.changes.added.map((added) => (
                              <Text key={added.id} size="small">
                                {`+ ${added.text}`}
                              </Text>
                            ))}
                          </Stack>
                        ) : null}
                        {next.changes.retired.length > 0 ? (
                          <Stack gap={2}>
                            <Text size="small" weight={600}>
                              {t('answerPrompt.set.draft_retired')}
                            </Text>
                            {next.changes.retired.map((retired) => (
                              <Text key={retired.id} size="small">
                                {`− ${retired.text}`}
                              </Text>
                            ))}
                          </Stack>
                        ) : null}
                        <Text size="small" tone="dim">
                          {next.release.default_action === 'release' && next.release.answer_by !== null
                            ? t('answerPrompt.set.wait_default', {
                                at: format.dateTime(next.release.answer_by),
                              })
                            : t('answerPrompt.set.wait_person')}
                        </Text>
                      </Stack>
                    </Note>
                  </Stack>
                ) : null}
              </Stack>
            );
          }}
        </Reading>

        <ListReading read={list} empty={<Empty icon="list">{t('answerPrompt.set.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('answerPrompt.set.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `prompt-${row.id}`}
                columns={[
                  {
                    key: 'text',
                    head: t('answerPrompt.set.col_prompt'),
                    cell: (row) => (
                      <Stack gap={2}>
                        <Link href={go.to('AnswerPrompt', { product: productKey, prompt: row.id })}>
                          {row.text}
                        </Link>
                        {!row.in_released && row.in_next ? (
                          <Chip state="sea">{t('answerPrompt.set.in_draft_only')}</Chip>
                        ) : null}
                      </Stack>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('answerPrompt.set.col_kind'),
                    cell: (row) => t(kindWords[row.kind]),
                  },
                  {
                    key: 'origin',
                    head: t('answerPrompt.set.col_origin'),
                    cell: (row) =>
                      row.origin in originWords
                        ? t(originWords[row.origin as keyof typeof originWords])
                        : humanizeOrigin(row.origin),
                  },
                  {
                    key: 'state',
                    head: t('answerPrompt.set.col_state'),
                    cell: (row) =>
                      retiringIds.has(row.id) ? (
                        <Chip state="watch">{t('answerPrompt.state.retiring')}</Chip>
                      ) : (
                        <Chip state="plain">{t(stateWords[row.state])}</Chip>
                      ),
                  },
                  {
                    key: 'share',
                    head: t('answerPrompt.set.col_share'),
                    numeric: true,
                    cell: (row) =>
                      row.share.value !== null
                        ? format.percent(row.share.value)
                        : `${format.number(row.share.named)} / ${format.number(row.share.answers)}`,
                  },
                  {
                    key: 'actions',
                    head: t('answerPrompt.actions'),
                    quiet: true,
                    cell: (row) =>
                      row.state === 'retired' ? null : retiringIds.has(row.id) ? (
                        <Button
                          label={t('answerPrompt.set.retiring')}
                          size="small"
                          disabled
                          anchor={`retire-prompt-${row.id}`}
                        />
                      ) : (
                        <ActButton
                          act={retireAct}
                          input={{ prompt_id: row.id }}
                          label={t('answerPrompt.set.retire')}
                          name={t('answerPrompt.set.retire_one', { text: row.text })}
                          size="small"
                          disabled={isArchived}
                          reason={archivedReason}
                          elsewhere
                          anchor={`retire-prompt-${row.id}`}
                        />
                      ),
                  },
                ]}
              />
              {list.hasMore ? (
                <Button label={t('answerPrompt.show_more')} onPress={list.more} anchor="prompts-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Stack>

      {adding ? (
        <AddPromptDialog productId={productId} onClose={() => setAdding(false)} onDone={onDone} />
      ) : null}
    </Card>
  );
}
