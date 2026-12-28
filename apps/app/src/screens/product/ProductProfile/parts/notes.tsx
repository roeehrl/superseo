/** What agents keep from talks with a person. A note guides how they work and is never a claim (22 section 10). */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import type { Product } from '@superseo/screens/shell';
import { AgentBadge, Avatar, Button, Card, Cols, Empty, Link, Panel, Row, Text } from '@superseo/ui';
import { useState } from 'react';
import { Asking, separator, useTold, WordsInput } from '../../ProductOverview/parts/shared.tsx';

const { useReadPages, useAct, useForm, useGo } = screenHooks('ProductProfile');

type AgentNote = DataOf<'main', 'agent.note_list'>['items'][number];

function Save({
  product,
  note,
  onClose,
  onDone,
}: {
  product: Product;
  note: AgentNote | null;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const source = note === null ? undefined : { body: note.body };
  const form = useForm('agent.note_save', {
    initial:
      note === null ? { product_id: product.id, body: '' } : { note_id: note.note_id, body: note.body },
    ...(source === undefined ? {} : { source }),
    refresh: ['agent.note_list'],
    onDone: () => onDone(t('productProfile.note.saved')),
  });
  const isReady = (form.values.body ?? '').trim() !== '' && form.isDirty;
  return (
    <Asking
      title={t(note === null ? 'productProfile.note.add' : 'productProfile.note.edit')}
      about={t('productProfile.note.about')}
      onClose={onClose}
      anchor="save-note"
      footer={
        <ActButton
          form={form}
          label={t('productProfile.note.save')}
          kind="ink"
          anchor="save-note-act"
          disabled={!isReady}
          reason={isReady ? undefined : t('productProfile.nothing_changed')}
        />
      }
    >
      <ChangedNote changed={form.changed} labels={{ body: t('productProfile.note.body') }} />
      <WordsInput
        field={form.field('body')}
        label={t('productProfile.note.body')}
        rows={4}
        maxLength={4000}
        anchor="field-note"
      />
    </Asking>
  );
}

export function Notes({ product }: { product: Product }) {
  const { t, format } = useWords();
  const go = useGo();
  const [told, tell] = useTold();
  const [open, setOpen] = useState<'new' | AgentNote | null>(null);
  const list = useReadPages(
    'agent.note_list',
    { product_id: product.id, limit: 50 },
    { events: ['chat.*', 'run.done'], idOf: ({ note_id }) => note_id },
  );
  const remove = useAct('agent.note_remove', {
    refresh: ['agent.note_list'],
    onDone: () => tell(t('productProfile.note.removed')),
  });
  const { whyNot: saveWhyNot } = useAct('agent.note_save');
  return (
    <Card
      title={t('productProfile.note.title')}
      level={2}
      note={t('productProfile.note.sub')}
      anchor="notes"
      actions={
        <Button
          label={t('productProfile.note.add')}
          icon="plus"
          size="small"
          anchor="add-note"
          disabled={product.state === 'archived' || saveWhyNot !== null}
          reason={
            (product.state === 'archived' ? t('productProfile.archived.about') : undefined) ??
            saveWhyNot ??
            undefined
          }
          call={{ operation: 'agent.note_save', input: { product_id: product.id } }}
          onPress={() => setOpen('new')}
        />
      }
      footer={
        <Text size="small" tone="dim">
          {t('productProfile.note.about')}
        </Text>
      }
    >
      {told}
      <ActAnswer act={remove} label={t('productProfile.note.remove')} />
      <ListReading read={list} empty={<Empty icon="edit">{t('productProfile.note.none')}</Empty>}>
        {(items) => (
          <Cols min={280} gap={12}>
            {items.map((note) => {
              const { note_id, body, source, thread, written_by, agent, created_at } = note;
              return (
                <Panel key={note_id} look="well" anchor={`note-${note_id}`} label={body}>
                  <Row gap={8} align="start">
                    {source === 'person' && written_by !== null ? (
                      <Avatar name={written_by.name} size="small" />
                    ) : (
                      <AgentBadge name={agent.name} size="small" />
                    )}
                    <Text grow>{body}</Text>
                  </Row>
                  <Row wrap gap={8}>
                    <Text size="small" tone="faint">
                      {[
                        format.day(created_at),
                        ...(source === 'person'
                          ? [
                              t('productProfile.note.by', {
                                name: written_by?.name ?? t('productProfile.platform'),
                              }),
                            ]
                          : source === 'agent'
                            ? [t('productProfile.note.by', { name: agent.name })]
                            : thread === null
                              ? [t('productProfile.note.from_chat')]
                              : []),
                      ].join(separator)}
                    </Text>
                    {thread === null ? null : (
                      <Link size="small" href={go.to('Chats', { thread: thread.id })}>
                        {thread.title ?? t('productProfile.note.private_chat')}
                      </Link>
                    )}
                  </Row>
                  <Row gap={6}>
                    <Button
                      label={t('productProfile.edit')}
                      name={t('productProfile.note.edit_name', { note: body })}
                      size="small"
                      kind="ghost"
                      icon="edit"
                      anchor={`edit-note-${note_id}`}
                      disabled={product.state === 'archived' || saveWhyNot !== null}
                      reason={
                        (product.state === 'archived' ? t('productProfile.archived.about') : undefined) ??
                        saveWhyNot ??
                        undefined
                      }
                      call={{ operation: 'agent.note_save', input: { note_id } }}
                      onPress={() => setOpen(note)}
                    />
                    <ActButton
                      act={remove}
                      input={{ note_id }}
                      label={t('productProfile.note.remove')}
                      name={t('productProfile.note.remove_name', { note: body })}
                      size="small"
                      kind="ghost"
                      icon="trash"
                      disabled={product.state === 'archived'}
                      reason={product.state === 'archived' ? t('productProfile.archived.about') : undefined}
                      anchor={`remove-note-${note_id}`}
                      elsewhere
                    />
                  </Row>
                </Panel>
              );
            })}
          </Cols>
        )}
      </ListReading>
      {open === null ? null : (
        <Save
          key={open === 'new' ? 'new' : open.note_id}
          product={product}
          note={open === 'new' ? null : (list.items.find(({ note_id }) => note_id === open.note_id) ?? open)}
          onClose={() => setOpen(null)}
          onDone={(says) => {
            setOpen(null);
            tell(says);
          }}
        />
      )}
    </Card>
  );
}
