/** What stands beside a thread: what it has loaded, its notes, what it may do, and its figures. */
import {
  ActAnswer,
  ActButton,
  isHidden,
  LevelPlaceholder,
  ListReading,
  Reading,
} from '@superseo/screens/answer';
import { useEveryPage, useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Facts,
  Field,
  Link,
  Mono,
  Panel,
  Prose,
  Row,
  Stack,
  Strong,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import type { Thread } from './chats.ts';

const { useRead, useReadPages, useAct, useForm, useGo } = screenHooks('Chats');

export function Loaded({ thread: { loaded, product } }: { thread: Thread }) {
  const { t } = useWords();
  const go = useGo();
  const version = loaded.product?.profile_version ?? null;
  return (
    <Card title={t('chats.loaded.title')} anchor="loaded">
      <Stack gap={12}>
        <Facts
          termWidth={120}
          items={[
            ...(loaded.product === null
              ? []
              : [
                  {
                    key: 'profile',
                    term: t('chats.loaded.profile', { product: loaded.product.name }),
                    value:
                      version === null
                        ? t('chats.loaded.no_version')
                        : t('chats.loaded.version', { version }),
                  },
                ]),
            {
              key: 'facts',
              term: t('chats.loaded.facts'),
              value: t('chats.loaded.facts_count', { count: loaded.facts }),
            },
            {
              key: 'never_say',
              term: t('chats.loaded.never_say'),
              value: t('chats.loaded.never_say_count', { count: loaded.never_say }),
            },
          ]}
        />
        {product === null ? null : (
          <Link size="small" href={go.to('ProductProfile', { product: product.key })}>
            {t('chats.loaded.open_profile')}
          </Link>
        )}
        <Strong>{t('chats.loaded.reads')}</Strong>
        {isHidden(loaded.reads) ? (
          <LevelPlaceholder hidden={loaded.reads} />
        ) : loaded.reads.length === 0 ? (
          <Text size="small" tone="dim">
            {t('chats.loaded.no_reads')}
          </Text>
        ) : (
          loaded.reads.map(({ operation, times }) => (
            <Row key={operation} wrap gap={8}>
              <Mono size="small">{operation}</Mono>
              <Text size="small" tone="faint">
                {t('chats.loaded.times', { count: times })}
              </Text>
            </Row>
          ))
        )}
      </Stack>
    </Card>
  );
}

type OneNote = DataOf<'main', 'agent.note_list'>['items'][number];

function NoteForm({ thread, note, onClose }: { thread: Thread; note: OneNote | null; onClose: () => void }) {
  const { t } = useWords();
  const body = note?.body ?? '';
  const form = useForm('agent.note_save', {
    initial: {
      body,
      ...(note === null
        ? { thread_id: thread.id, ...(thread.agent.id === null ? {} : { agent_id: thread.agent.id }) }
        : { note_id: note.note_id }),
    },
    source: { body },
    sourceBy: note?.written_by?.name,
    refresh: ['agent.note_list'],
    onDone: onClose,
  });
  const field = form.field('body');
  const text = field.value ?? '';
  const why =
    text.trim() === '' ? t('chats.notes.empty') : form.isDirty ? undefined : t('chats.notes.unchanged');
  return (
    <Stack gap={8}>
      <ChangedNote changed={form.changed} labels={{ body: t('chats.notes.body') }} />
      <Field label={t('chats.notes.body')} error={field.error}>
        <Textarea value={text} onChange={field.onChange} rows={4} anchor="note-text" />
      </Field>
      <Row wrap align="start">
        <ActButton
          form={form}
          label={t('chats.notes.save')}
          size="small"
          anchor="save-note"
          disabled={why !== undefined}
          reason={why}
        />
        <Button
          label={t('chats.notes.cancel')}
          kind="ghost"
          size="small"
          anchor="cancel-note"
          onPress={() => {
            form.reset();
            onClose();
          }}
        />
      </Row>
    </Stack>
  );
}

export function Notes({ thread }: { thread: Thread }) {
  const { t, format } = useWords();
  // A note that is open in its form, or a new one.
  const [open, setOpen] = useState<string | null>(null);
  const whyNot = useWhyNot('agent.note_save');
  const notes = useReadPages(
    'agent.note_list',
    { thread_id: thread.id },
    { events: ['run.*'], idOf: ({ note_id }) => note_id },
  );
  const remove = useAct('agent.note_remove', { refresh: ['agent.note_list'] });
  const canKeep = thread.agent.type === 'orchestrator' || thread.agent.type === 'supervisor';
  const close = () => setOpen(null);
  return (
    <Card title={t('chats.notes.title')} anchor="notes">
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('chats.notes.about')}
        </Text>
        <ListReading read={notes} empty={<Text size="control">{t('chats.notes.none')}</Text>}>
          {(items) =>
            items.map((note) => (
              <Panel key={note.note_id} anchor={`note-${note.note_id}`} label={t('chats.notes.body')}>
                {open === note.note_id ? (
                  <NoteForm thread={thread} note={note} onClose={close} />
                ) : (
                  <Stack gap={8}>
                    <Prose>{note.body}</Prose>
                    <Text size="small" tone="faint">
                      {t('chats.notes.version', {
                        version: note.version,
                        at: format.dateTime(note.created_at),
                      })}
                    </Text>
                    <Row wrap gap={8}>
                      <Button
                        label={t('chats.notes.edit')}
                        size="small"
                        kind="ghost"
                        icon="edit"
                        anchor={`edit-${note.note_id}`}
                        disabled={whyNot !== null}
                        reason={whyNot ?? undefined}
                        onPress={() => setOpen(note.note_id)}
                      />
                      <ActButton
                        act={remove}
                        input={{ note_id: note.note_id }}
                        label={t('chats.notes.remove')}
                        size="small"
                        kind="ghost"
                        anchor={`remove-${note.note_id}`}
                        elsewhere
                      />
                    </Row>
                  </Stack>
                )}
              </Panel>
            ))
          }
        </ListReading>
        <ActAnswer act={remove} label={t('chats.notes.remove')} done={t('chats.notes.removed')} />
        {open === 'new' ? (
          <NoteForm thread={thread} note={null} onClose={close} />
        ) : canKeep ? (
          <Row>
            <Button
              label={t('chats.notes.add')}
              size="small"
              icon="plus"
              anchor="add-note"
              disabled={whyNot !== null}
              reason={whyNot ?? undefined}
              onPress={() => setOpen('new')}
            />
          </Row>
        ) : null}
      </Stack>
    </Card>
  );
}

const rawBacktickIdent = /\s*\(`[^`]+`\)/g;
const backtickWrap = /`([^`]+)`/g;
const plainSettingText = (text: string) =>
  text.replace(rawBacktickIdent, '').replace(backtickWrap, '$1').replace(/\s+/g, ' ').trim();

/** The autonomy in force and the standing approvals: the same release rule as everywhere (chapter 28 section 2). */
export function MayDo({ productId }: { productId: string | undefined }) {
  const { t } = useWords();
  const go = useGo();
  const settings = useRead('settings.get', {}, { events: [] });
  // Omit product_id so org-wide standing approvals (product_id: null) are returned and filtered here.
  const standing = useReadPages(
    'standing.list',
    { states: ['active', 'proposed'], limit: 50 },
    { events: ['standing.*'] },
  );
  useEveryPage(standing);
  return (
    <Card title={t('chats.may.title')} anchor="may">
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('chats.may.about')}
        </Text>
        <Reading read={settings}>
          {({ autonomy }) =>
            autonomy.map(({ row, what, value, by_default }) => (
              <Stack key={row} gap={0} anchor={`may-${row}`} label={plainSettingText(what)}>
                <Text size="control">{plainSettingText(what)}</Text>
                <Text size="small" tone="faint">
                  {value === 'default'
                    ? t('chats.may.default', { what: plainSettingText(by_default) })
                    : t(value === 'wait' ? 'chats.may.wait' : 'chats.may.auto')}
                </Text>
              </Stack>
            ))
          }
        </Reading>
        <ListReading
          read={standing}
          empty={
            <Stack gap={8}>
              <Strong>{t('chats.may.standing')}</Strong>
              <Text size="small">{t('chats.may.no_standing')}</Text>
            </Stack>
          }
        >
          {(all) => {
            const items = all.filter(
              ({ product_id }) => productId === undefined || product_id === null || product_id === productId,
            );
            const active = items.filter(({ state }) => state === 'active');
            const proposed = items.filter(({ state }) => state === 'proposed');
            const links = (of: typeof items) =>
              of.map(({ id, sentence }) => (
                <Link key={id} size="small" href={go.to('StandingApprovalDetail', { standing: id })}>
                  {sentence}
                </Link>
              ));
            return (
              <Stack gap={8}>
                <Strong>{t('chats.may.standing')}</Strong>
                {active.length === 0 ? <Text size="small">{t('chats.may.no_standing')}</Text> : links(active)}
                {proposed.length === 0 ? null : <Strong>{t('chats.may.proposed')}</Strong>}
                {links(proposed)}
              </Stack>
            );
          }}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function ThreadFacts({ thread }: { thread: Thread }) {
  const { t, format } = useWords();
  const { owner, answered_at, created_at } = thread;
  const opened = format.dateTime(created_at);
  return (
    <Card title={t('chats.facts.title')} anchor="figures">
      <Facts
        termWidth={88}
        items={[
          {
            key: 'opened',
            term: t('chats.facts.opened'),
            value: thread.opened_by_agent ? t('chats.facts.opened_by_agent', { at: opened }) : opened,
          },
          ...(answered_at === null
            ? []
            : [{ key: 'answered', term: t('chats.facts.answered'), value: format.dateTime(answered_at) }]),
          ...(owner === null ? [] : [{ key: 'owner', term: t('chats.facts.owner'), value: owner.name }]),
          { key: 'messages', term: t('chats.facts.messages'), value: format.number(thread.message_count) },
          { key: 'cost', term: t('chats.facts.cost'), value: format.money(thread.cost_micros) },
        ]}
      />
    </Card>
  );
}
