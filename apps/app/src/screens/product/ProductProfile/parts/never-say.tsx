/** What no draft may say: the entries of the organization and those of the product, each with its reason. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Dot,
  Empty,
  Field,
  Icon,
  List,
  ListRow,
  Row,
  Select,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking, separator, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';

const { useAct, useForm } = screenHooks('ProductProfile');

export type NeverSay = DataOf<'main', 'fact.never_say_list'>['items'][number];

const refresh = ['fact.never_say_list', 'product.profile_get', 'product.list', 'draft.list'] as const;

const kindWords = {
  phrase: 'productProfile.never.kind.phrase',
  pattern: 'productProfile.never.kind.pattern',
  topic: 'productProfile.never.kind.topic',
  name: 'productProfile.never.kind.name',
  claim: 'productProfile.never.kind.claim',
} as const satisfies Record<NeverSay['kind'], string>;
const kinds = ['phrase', 'pattern', 'topic', 'name', 'claim'] as const;

function Add({
  product,
  onClose,
  onDone,
}: {
  product: Product;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('fact.never_say_add', {
    initial: { product_id: product.id, kind: 'phrase', value: '', reason: '' },
    refresh,
    onDone: ({ drafts_checked_again }) =>
      onDone(
        [
          t('productProfile.never.added'),
          t('productProfile.checked_again', { count: drafts_checked_again }),
        ].join(' '),
      ),
  });
  const kind = form.field('kind');
  const of = form.field('product_id');
  const value = form.field('value');
  const isReady = (value.value ?? '').trim() !== '';
  return (
    <Asking
      title={t('productProfile.never.add')}
      about={t('productProfile.never.add_about')}
      onClose={onClose}
      anchor="add-phrase"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.never.add')}
          kind="ink"
          anchor="add-phrase-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('productProfile.never.needs_words')}
        />
      }
    >
      <Field label={t('productProfile.never.kind')} error={kind.error}>
        <Select
          value={kind.value ?? 'phrase'}
          onChange={kind.onChange}
          closeLabel={words('answer.close')}
          options={kinds.map((one) => ({ value: one, label: t(kindWords[one]) }))}
          anchor="field-kind"
        />
      </Field>
      <WordsInput
        field={value}
        label={t('productProfile.never.value')}
        maxLength={500}
        anchor="field-value"
      />
      <WordsInput
        field={form.field('reason')}
        label={t('productProfile.never.why')}
        hint={t('productProfile.never.why_about')}
        maxLength={1000}
        anchor="field-why"
      />
      <Field label={t('productProfile.holds_for')} error={of.error}>
        <Select
          value={of.value ?? ''}
          onChange={(next) => of.onChange(next === '' ? null : next)}
          closeLabel={words('answer.close')}
          options={[
            { value: product.id, label: product.name },
            { value: '', label: t('productProfile.every_product') },
          ]}
          anchor="field-holds-for"
        />
      </Field>
    </Asking>
  );
}

function Remove({
  entry,
  onClose,
  onDone,
}: {
  entry: NeverSay;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('fact.never_say_remove', {
    initial: { entry_id: entry.id, reason: '' },
    refresh,
    onDone: ({ drafts_checked_again }) =>
      onDone(
        [
          t('productProfile.never.removed'),
          t('productProfile.checked_again', { count: drafts_checked_again }),
        ].join(' '),
      ),
  });
  return (
    <Asking
      title={t('productProfile.never.remove_title')}
      about={t('productProfile.never.remove_about', { value: entry.value })}
      onClose={onClose}
      anchor="remove-phrase"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.never.remove')}
          kind="danger"
          anchor="remove-phrase-act"
        />
      }
    >
      <WordsInput
        field={form.field('reason')}
        label={t('productProfile.reason')}
        hint={t('productProfile.never.reason_kept')}
        rows={2}
        maxLength={1000}
        anchor="field-remove-reason"
      />
    </Asking>
  );
}

export function NeverSayList({
  product,
  list,
  isWhole,
}: {
  product: Product;
  list: ReadPages<DataOf<'main', 'fact.never_say_list'>>;
  isWhole: boolean;
}) {
  const { t, format } = useWords();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<'add' | NeverSay | null>(null);
  const confirm = useAct('fact.never_say_add', {
    refresh,
    onDone: ({ drafts_checked_again }) =>
      tell(
        [
          t('productProfile.never.added'),
          t('productProfile.checked_again', { count: drafts_checked_again }),
        ].join(' '),
      ),
  });
  // One that a person refused is no entry, and what waits for a yes comes first.
  const entries = list.items
    .filter(({ state }) => state !== 'rejected')
    .toSorted((one, other) => Number(other.state === 'proposed') - Number(one.state === 'proposed'));
  const title = t('productProfile.never.title');
  const stopped = list.beside?.stopped_28_days ?? null;
  const isArchived = product.state === 'archived';
  const archivedReason = isArchived ? t('productProfile.archived.about') : undefined;
  const done = (says: string) => {
    setOpen(null);
    tell(says);
  };
  return (
    <Card
      title={title}
      level={2}
      note={isWhole ? format.number(entries.filter(({ state }) => state === 'confirmed').length) : undefined}
      body="flush"
      anchor="never-say"
      actions={
        <Button
          label={t('productProfile.never.add')}
          icon="plus"
          size="small"
          anchor="open-add-phrase"
          disabled={isArchived || confirm.whyNot !== null}
          reason={archivedReason ?? confirm.whyNot ?? undefined}
          call={{ operation: 'fact.never_say_add', input: { product_id: product.id } }}
          onPress={() => setOpen('add')}
        />
      }
      footer={
        <Text size="small" tone="dim">
          {[
            t('productProfile.never.about'),
            ...(stopped === null ? [] : [t('productProfile.never.stopped_all', { count: stopped })]),
          ].join(' ')}
        </Text>
      }
    >
      {told}
      <ActAnswer act={confirm} label={t('productProfile.never.confirm')} />
      <ListReading read={list} empty={<Empty icon="lock">{t('productProfile.never.none')}</Empty>}>
        {() => (
          <List label={title}>
            {entries.map((entry, at) => (
              <ListRow
                key={entry.id}
                title={entry.value}
                anchor={`never-say-${entry.id}`}
                top
                last={at === entries.length - 1}
                lead={entry.kind === 'phrase' ? <Dot state="foul" /> : <Icon name="lock" size={12} />}
                meta={
                  <Row wrap gap={8}>
                    <Tag>{t(kindWords[entry.kind])}</Tag>
                    <Text size="small" tone="dim">
                      {[
                        ...(entry.reason === '' ? [] : [entry.reason]),
                        ...(entry.product_id === null ? [t('productProfile.every_product')] : []),
                      ].join(separator)}
                    </Text>
                  </Row>
                }
                trail={
                  <Stack gap={4}>
                    {entry.stopped_28_days === null ? (
                      <Text size="tiny" align="end" tone="faint">
                        {t('productProfile.never.counted_in_total')}
                      </Text>
                    ) : (
                      <Text
                        size="tiny"
                        face="mono"
                        align="end"
                        tone={entry.stopped_28_days === 0 ? 'faint' : 'watch'}
                      >
                        {t('productProfile.lists.stopped', { count: entry.stopped_28_days })}
                      </Text>
                    )}
                    {entry.state === 'proposed' ? (
                      <ActButton
                        act={confirm}
                        input={{ entry_id: entry.id }}
                        label={t('productProfile.never.confirm')}
                        name={t('productProfile.never.confirm_name', { value: entry.value })}
                        size="small"
                        kind="primary"
                        disabled={isArchived}
                        reason={archivedReason}
                        anchor={`confirm-phrase-${entry.id}`}
                        elsewhere
                      />
                    ) : (
                      <RemoveButton entry={entry} isArchived={isArchived} onPress={() => setOpen(entry)} />
                    )}
                  </Stack>
                }
              />
            ))}
          </List>
        )}
      </ListReading>
      {open === 'add' ? <Add product={product} onClose={() => setOpen(null)} onDone={done} /> : null}
      {open !== null && open !== 'add' ? (
        <Remove entry={open} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
    </Card>
  );
}

/** Only an admin takes an entry away, and the button says so to everybody else. */
function RemoveButton({
  entry,
  isArchived,
  onPress,
}: {
  entry: NeverSay;
  isArchived: boolean;
  onPress: () => void;
}) {
  const { t } = useWords();
  const { whyNot } = useAct('fact.never_say_remove');
  const archivedReason = isArchived ? t('productProfile.archived.about') : undefined;
  return (
    <Button
      label={t('productProfile.never.remove')}
      name={t('productProfile.never.remove_name', { value: entry.value })}
      size="small"
      kind="ghost"
      anchor={`remove-phrase-${entry.id}`}
      disabled={isArchived || whyNot !== null}
      reason={archivedReason ?? whyNot ?? undefined}
      call={{ operation: 'fact.never_say_remove', input: { entry_id: entry.id } }}
      onPress={onPress}
    />
  );
}
