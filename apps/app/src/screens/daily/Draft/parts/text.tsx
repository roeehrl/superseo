/** The text: a tab for each version with its author, the flagged phrases marked, and the editor. Chapter 18a section 8.4. */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Compared,
  Field,
  Flagged,
  Input,
  Mono,
  Note,
  Prose,
  Row,
  Stack,
  Strong,
  Tabs,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import {
  compare,
  countWords,
  type Draft,
  draftReads,
  fieldsOf,
  filesOf,
  isClosed,
  keyOf,
  newestOf,
  piecesOf,
  problemsOf,
  type Venue,
  type Version,
} from './draft.ts';
import { type Fixes, Flag } from './flags.tsx';

const { useForm, useParams } = screenHooks('Draft');

/** The editor. It begins with the newest version, and what is saved is a new one. */
function Editor({
  draft,
  version,
  venue,
  onSaved,
  onClose,
}: {
  draft: Draft;
  version: Version;
  venue: Venue | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const names = fieldsOf(version);
  const form = useForm('draft.save', {
    initial: { draft_id: draft.id, title: draft.title, body: version.body, fields: version.fields },
    source: { title: draft.title, body: version.body, fields: version.fields },
    sourceBy: version.author?.name,
    refresh: draftReads,
    onDone: onSaved,
  });
  const title = form.field('title');
  const body = form.field('body');
  const note = form.field('note');
  form.field('fields');
  const fields = form.values.fields ?? {};
  const text = body.value ?? '';
  return (
    <Stack gap={16}>
      <ChangedNote
        changed={form.changed}
        labels={{ title: t('draft.text.heading'), body: t('draft.text.body') }}
      />
      <Field label={t('draft.text.heading')} error={title.error}>
        <Input value={title.value ?? ''} onChange={title.onChange} anchor="edit-title" />
      </Field>
      {version.body === null ? null : (
        <Field
          label={t('draft.text.body')}
          hint={t('draft.text.characters', { count: text.length })}
          error={body.error}
        >
          <Textarea value={text} onChange={body.onChange} rows={14} anchor="text" />
        </Field>
      )}
      {names.map(([name], at) => {
        const limit = venue?.fields[name]?.characters_most;
        const value = fields[name];
        const written = typeof value === 'string' ? value : '';
        return (
          <Field
            key={name}
            label={venue?.fields[name]?.label ?? name}
            hint={
              limit === undefined
                ? t('draft.text.characters', { count: written.length })
                : t('draft.preview.limit', { used: written.length, most: format.number(limit) })
            }
            error={form.errors[`fields.${name}`]}
          >
            <Textarea
              value={written}
              onChange={(changed) => form.set({ fields: { ...fields, [name]: changed } })}
              rows={2}
              anchor={version.body === null && at === 0 ? 'text' : `field-${name}`}
            />
          </Field>
        );
      })}
      {version.body === null && names.length === 0 ? (
        <Text tone="dim" anchor="text">
          {t('draft.text.none')}
        </Text>
      ) : null}
      <Field
        label={t('draft.text.note')}
        note={t('draft.text.optional')}
        hint={t('draft.text.note_hint')}
        error={note.error}
      >
        <Input
          value={note.value ?? ''}
          onChange={(changed) => note.onChange(changed === '' ? undefined : changed)}
          anchor="edit-note"
        />
      </Field>
      <Row wrap align="start">
        <ActButton
          form={form}
          label={t('draft.text.save')}
          kind="primary"
          anchor="save"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('draft.text.unchanged')}
        />
        <Button label={t('draft.text.cancel')} kind="ghost" anchor="cancel-edit" onPress={onClose} />
      </Row>
    </Stack>
  );
}

function Written({ version, venue }: { version: Version; venue: Venue | null }) {
  const { t } = useWords();
  const found = problemsOf(version);
  const files = filesOf(version);
  const fields = fieldsOf(version);
  const hasText = version.body !== null && version.body !== '';
  return (
    <Stack gap={16}>
      {hasText ? (
        <Prose anchor="text">
          {piecesOf(version.body ?? '', found).map(({ text, found: key }) =>
            key === null ? (
              text
            ) : (
              <Flagged key={key} anchor={`flag-${key}`}>
                {text}
              </Flagged>
            ),
          )}
        </Prose>
      ) : null}
      {fields.map(([name, value], at) => (
        <Stack key={name} gap={4}>
          <Text size="small" tone="faint">
            {venue?.fields[name]?.label ?? name}
          </Text>
          <Prose {...(!hasText && at === 0 ? { anchor: 'text' } : {})}>{value}</Prose>
        </Stack>
      ))}
      {files.length === 0 ? null : (
        <Stack gap={12}>
          <Strong>{t('draft.text.files')}</Strong>
          {files.map(({ path, before, after }, at) => (
            <Stack key={path} gap={4}>
              <Mono size="small">{path}</Mono>
              <Compared
                parts={compare(before, after)}
                {...(!hasText && fields.length === 0 && at === 0 ? { anchor: 'text' } : {})}
              />
            </Stack>
          ))}
        </Stack>
      )}
      {hasText || fields.length > 0 || files.length > 0 ? null : (
        <Text tone="dim" anchor="text">
          {t('draft.text.none')}
        </Text>
      )}
    </Stack>
  );
}

export function TheText({
  draft,
  version,
  venue,
  fixes,
}: {
  draft: Draft;
  version: Version;
  venue: Venue | null;
  fixes: Fixes;
}) {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  const [editing, setEditing] = useState(false);
  const [isSaved, setSaved] = useState(false);
  const whyNot = useWhyNot('draft.save');
  const newest = newestOf(draft)?.version ?? version.version;
  const isNewest = version.version === newest;
  const canEdit = isNewest && !isClosed(draft);
  const isEditing = editing && canEdit;
  const found = problemsOf(version);
  const body = version.body ?? '';
  // A store page and a form have fields in place of one text, or beside it.
  const texts = [...(body === '' ? [] : [body]), ...fieldsOf(version).map(([, value]) => value)];
  const characters = texts.reduce((sum, { length }) => sum + length, 0);
  const words = texts.reduce((sum, one) => sum + countWords(one), 0);
  const open = (number: number) => {
    setSaved(false);
    setParams({ version: number === newest ? null : String(number) });
  };
  return (
    <Card
      title={t('draft.text.title')}
      level={2}
      actions={
        canEdit && !isEditing ? (
          <Button
            label={t('draft.text.edit')}
            icon="edit"
            size="small"
            anchor="edit"
            disabled={whyNot !== null}
            reason={whyNot ?? undefined}
            onPress={() => {
              setSaved(false);
              setEditing(true);
            }}
          />
        ) : null
      }
      footer={
        <Row wrap gap={12}>
          {texts.length === 0 ? null : (
            <>
              <Mono size="tiny">{t('draft.text.characters', { count: characters })}</Mono>
              <Text size="small">{t('draft.text.words', { count: words })}</Text>
            </>
          )}
          <Text size="small" tone="faint">
            {version.checked_at === null
              ? t('draft.text.unchecked')
              : t('draft.text.checked', { at: format.dateTime(version.checked_at) })}
          </Text>
        </Row>
      }
    >
      <Stack gap={16}>
        {draft.versions.length < 2 || isEditing ? null : (
          <Tabs
            flat
            label={t('draft.text.versions')}
            current={String(version.version)}
            onChange={(key) => open(Number(key))}
            items={[...draft.versions]
              .sort((one, other) => one.version - other.version)
              .map(({ version: number, author }) => ({
                key: String(number),
                label:
                  author === null
                    ? t('draft.text.version', { version: number })
                    : `${t('draft.text.version', { version: number })} · ${author.name}`,
              }))}
          />
        )}
        {isNewest ? null : (
          <Note
            title={t('draft.text.older', { version: newest })}
            anchor="older-version"
            actions={<Button label={t('draft.text.newest')} size="small" onPress={() => open(newest)} />}
          />
        )}
        {isSaved ? <Note state="fair" title={t('draft.text.saved')} told anchor="saved" /> : null}
        {isEditing ? (
          <Editor
            draft={draft}
            version={version}
            venue={venue}
            onSaved={() => {
              setEditing(false);
              setSaved(true);
              setParams({ version: null });
            }}
            onClose={() => setEditing(false)}
            key={draft.id}
          />
        ) : (
          <Written version={version} venue={venue} />
        )}
        {found.map((one, at) => {
          const key = keyOf(one, at);
          const isMarked = !isEditing && one.problem.words.trim() !== '' && body.includes(one.problem.words);
          return (
            <Flag
              key={key}
              draft={draft}
              version={version}
              found={one}
              fixes={fixes}
              anchor={isMarked ? undefined : `flag-${key}`}
            />
          );
        })}
      </Stack>
    </Card>
  );
}
