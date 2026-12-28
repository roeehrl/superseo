/** The platform's own notes about an organization. No route of the main app returns one. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Field, List, ListRow, Text, Textarea } from '@superseo/ui';
import { type Detail, isBlank } from './customer.ts';

const { useForm } = screenHooks('AdminCustomers');

export function Notes({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { notes, notes_count } = detail;
  const form = useForm('customer.note_add', {
    initial: { org_id: detail.id },
    refresh: ['customer.get', 'audit.list'],
    // The note stands in the list now, and the next one begins empty.
    onDone: () => form.set({ note: undefined }),
  });
  const note = form.field('note');
  const isEmpty = isBlank(note.value);
  return (
    <Card
      title={t('adminCustomers.notes.title')}
      level={2}
      note={t('adminCustomers.notes.about')}
      anchor="notes"
    >
      <Col gap={12}>
        {notes.length === 0 ? (
          <Text tone="dim">{t('adminCustomers.notes.none')}</Text>
        ) : (
          <List label={t('adminCustomers.notes.title')}>
            {notes.map(({ id, note: text, by, at }, place) => (
              <ListRow
                key={id}
                title={text}
                last={place === notes.length - 1}
                anchor={`note-${id}`}
                meta={
                  <Text size="small" tone="dim">
                    {t('adminCustomers.notes.by', { name: by, at: format.dateTime(at) })}
                  </Text>
                }
              />
            ))}
          </List>
        )}
        {notes_count > notes.length ? (
          <Text size="small" tone="dim">
            {t('adminCustomers.notes.part', { shown: notes.length, count: notes_count })}
          </Text>
        ) : null}
        <Field label={t('adminCustomers.notes.new')} error={note.error}>
          <Textarea
            value={note.value ?? ''}
            onChange={note.onChange}
            maxLength={4000}
            rows={3}
            anchor="note-text"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminCustomers.notes.add')}
          anchor="note-add"
          disabled={isEmpty}
          done={t('adminCustomers.notes.added')}
        />
      </Col>
    </Card>
  );
}
