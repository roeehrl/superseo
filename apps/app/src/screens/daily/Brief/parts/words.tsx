/**
 * The person's own words, and the checks that are code. Nothing here is stored and no agent fills it: what is typed
 * is held as an unsaved edit, so leaving asks first. Chapter 18a section 8.5, chapter 23 section 3.
 */
import { checkWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Strong,
  Text,
  Textarea,
  TierTag,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import { countWords, type Venue } from './brief.ts';

const { useRead } = screenHooks('Brief');

export interface Written {
  readonly title: string;
  readonly body: string;
}
export const nothingWritten: Written = { title: '', body: '' };
export const isWritten = ({ title, body }: Written): boolean => title !== '' || body !== '';

type Found = DataOf<'main', 'draft.check'>;

function Problems({ found, isOlder }: { found: Found; isOlder: boolean }) {
  const { t, format, locale } = useWords();
  const { problems, checks, passes } = found;
  const partly = checks.filter(({ coverage }) => coverage === 'code_part');
  const notRun = checks.filter(({ state }) => state === 'not_run');
  const title =
    problems.length === 0
      ? passes
        ? t('brief.words.passes')
        : undefined
      : t('brief.words.problems', { count: problems.length });
  return (
    <Stack gap={12} anchor="check-answer">
      <Note
        state={passes ? (problems.length === 0 ? 'fair' : 'watch') : 'foul'}
        told
        {...(title ? { title } : {})}
      >
        <Stack gap={4}>
          {isOlder ? <Text>{t('brief.words.older')}</Text> : null}
          {notRun.map(({ check, why }) => (
            <Text key={check}>
              {t('brief.words.not_run', { check: checkWord(locale, check), why: why ?? '' })}
            </Text>
          ))}
          {partly.length === 0 ? null : (
            <Text size="small">
              {t('brief.words.part', {
                checks: format.list(partly.map(({ check }) => checkWord(locale, check))),
              })}
            </Text>
          )}
        </Stack>
      </Note>
      {problems.length === 0 ? null : (
        <List label={t('brief.words.problems', { count: problems.length })}>
          {problems.map(({ check, words, reason, flag }, at) => (
            <ListRow
              key={`${check}-${flag}-${words}`}
              top
              last={at === problems.length - 1}
              anchor={`problem-${at + 1}`}
              title={words === '' ? checkWord(locale, check) : words}
              meta={
                <Stack gap={0}>
                  <Text size="control">{reason}</Text>
                  <Text size="small" tone="faint">
                    {t('brief.words.in_check', {
                      number: checks.find((one) => one.check === check)?.number ?? 0,
                      check: checkWord(locale, check),
                    })}
                  </Text>
                </Stack>
              }
            />
          ))}
        </List>
      )}
    </Stack>
  );
}

export function YourWords({
  draftId,
  venue,
  written,
  onWrite,
  onBlockedChange,
  tier,
}: {
  draftId: string;
  venue: Venue | null;
  written: Written;
  onWrite: (written: Written) => void;
  onBlockedChange?: (reason: string | null) => void;
  tier: string;
}) {
  const { t, format } = useWords();
  // What was last asked about. The text goes on changing while the answer stands.
  const [asked, setAsked] = useState<Written | null>(null);
  const read = useRead(
    'draft.check',
    asked === null
      ? null
      : { draft_id: draftId, body: asked.body, ...(asked.title === '' ? {} : { title: asked.title }) },
    { events: [] },
  );
  useEffect(() => {
    if (onBlockedChange === undefined) return;
    if (read.state !== 'ready') {
      onBlockedChange(null);
      return;
    }
    const blocking = read.data.problems.find(
      (problem) =>
        (problem.check === 'fact_sheet' || problem.check === 'never_say') && problem.level === 'fail',
    );
    onBlockedChange(blocking !== undefined ? blocking.reason : null);
  }, [onBlockedChange, read.state, read.data]);
  const { title, body } = written;
  const most = venue?.fields.title?.characters_most;
  const titleHints = [
    ...(venue?.title_form == null ? [] : [venue.title_form]),
    ...(most === undefined
      ? []
      : [t('brief.words.title_count', { used: title.length, most: format.number(most) })]),
  ];
  const isSame = asked !== null && asked.title === title && asked.body === body;
  const isEmpty = body.trim() === '';
  return (
    <Card
      title={t('brief.words.title')}
      note={t('brief.words.note')}
      actions={<TierTag tier="brief_only">{tier}</TierTag>}
      footer={
        <Stack gap={8} grow>
          <Row wrap>
            <Button
              label={t('brief.words.check')}
              icon="shieldok"
              kind="ink"
              anchor="check-text"
              disabled={isEmpty}
              reason={isEmpty ? t('brief.words.empty') : undefined}
              busy={read.state === 'loading'}
              onPress={() => (isSame ? read.retry() : setAsked(written))}
            />
            {isEmpty ? null : <CopyButton text={body} label={t('brief.words.copy')} />}
          </Row>
          <Text size="small" tone="dim">
            {t('brief.words.check_about')}
          </Text>
          <Row wrap gap={6}>
            <Chip state="plain">{t('brief.words.pill.fact_sheet')}</Chip>
            <Chip state="plain">{t('brief.words.pill.never_say')}</Chip>
            <Chip state="plain">{t('brief.words.pill.mechanical')}</Chip>
            <Chip state="plain">{t('brief.words.pill.rulebook')}</Chip>
          </Row>
        </Stack>
      }
    >
      <Stack gap={16}>
        {venue?.url != null ? (
          <Field label={t('brief.words.link')}>
            <Input value={venue.url} onChange={() => {}} disabled mono />
          </Field>
        ) : null}
        <Field
          label={t('brief.words.heading')}
          note={t('brief.words.optional')}
          hint={titleHints.length === 0 ? undefined : titleHints.join(' · ')}
        >
          <Input
            value={title}
            onChange={(changed) => onWrite({ ...written, title: changed })}
            maxLength={1000}
            anchor="your-title"
          />
        </Field>
        <Field
          label={t('brief.words.body')}
          hint={t('brief.words.count', { words: countWords(body), characters: body.length })}
        >
          <Textarea
            value={body}
            onChange={(changed) => onWrite({ ...written, body: changed })}
            rows={9}
            anchor="your-words"
          />
        </Field>
        <Text size="small" tone="faint">
          {t('brief.words.kept')}
        </Text>
        {asked === null ? null : (
          <Reading read={read}>
            {(found) => (
              <Stack gap={8}>
                <Strong>{t('brief.words.check')}</Strong>
                <Problems found={found} isOlder={!isSame} />
              </Stack>
            )}
          </Reading>
        )}
      </Stack>
    </Card>
  );
}
