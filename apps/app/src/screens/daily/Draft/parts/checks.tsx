/** The eight checks in their order, with the version that they ran on. Chapter 18a section 8.4, chapter 23 section 2. */
import { checkWord, stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, List, ListRow, Mono, Stack, Text } from '@superseo/ui';
import { Dots, type DotsProps } from '@superseo/ui/charts';
import { type Check, checkLooks, type Draft, draftReads, isClosed, newestOf, type Version } from './draft.ts';

const { useAct } = screenHooks('Draft');

const dots = {
  pending: 'mute',
  pass: 'fair',
  warn: 'watch',
  fail: 'foul',
  not_run: 'watch',
  overridden: 'watch',
  stale: 'mute',
} as const satisfies Record<Check['state'], DotsProps['parts'][number]['tone']>;

const readers = {
  agreed: 'draft.checks.reader.agreed',
  disagreed: 'draft.checks.reader.disagreed',
  not_run: 'draft.checks.reader.not_run',
} as const;

function CheckRow({ check, isLast }: { check: Check; isLast: boolean }) {
  const { t, format, locale } = useWords();
  const { number, key, state, problems, why, retry_at } = check;
  const found = problems.map(({ reason }) => reason);
  const about =
    why ??
    (found.length > 0
      ? found.join(' ')
      : state === 'pending' || state === 'stale'
        ? t('draft.checks.waits')
        : t('draft.checks.fine'));
  return (
    <ListRow
      top
      last={isLast}
      anchor={`check-${number}`}
      title={checkWord(locale, key)}
      lead={
        <Mono size="tiny" tone="faint">
          {String(number)}
        </Mono>
      }
      meta={
        <Text size="small" tone="dim">
          {about}
          {retry_at === null ? '' : ` ${t('draft.checks.retry', { at: format.dateTime(retry_at) })}`}
        </Text>
      }
      trail={<Chip state={checkLooks[state]}>{stateWord(locale, 'guardrail_checks', state)}</Chip>}
    />
  );
}

export function EightChecks({ draft, version }: { draft: Draft; version: Version }) {
  const { t, format } = useWords();
  const again = useAct('draft.recheck', { refresh: draftReads });
  const checks = [...version.checks].sort((one, other) => one.number - other.number);
  const passed = checks.filter(({ state }) => state === 'pass' || state === 'overridden').length;
  const isStopped = checks.some(({ state }) => state === 'fail');
  // The requests are the newest first. The last of this version says whether it was read a second time.
  const read = draft.requests.find(
    ({ draft_version_id, second_reader }) => draft_version_id === version.id && second_reader !== null,
  );
  return (
    <Card
      title={t('draft.checks.title')}
      body="flush"
      actions={
        <Chip state={isStopped ? 'foul' : passed === checks.length ? 'fair' : 'plain'}>
          {t('draft.checks.sum', { passed, all: checks.length })}
        </Chip>
      }
      footer={
        <Stack gap={8} grow>
          <Text size="small" tone="dim">
            {version.checked_at === null
              ? t('draft.checks.never', { version: version.version })
              : t('draft.checks.ran', {
                  version: version.version,
                  at: format.dateTime(version.checked_at),
                })}
          </Text>
          {version.id === newestOf(draft)?.id && !isClosed(draft) ? (
            <ActButton
              act={again}
              input={{ draft_id: draft.id }}
              label={t('draft.checks.again')}
              icon="refresh"
              size="small"
              anchor="run-again"
              done={t('draft.checks.again_done')}
            />
          ) : null}
        </Stack>
      }
    >
      <Stack pad={16}>
        <Dots
          label={t('draft.checks.sum', { passed, all: checks.length })}
          parts={checks.map(({ state }) => ({ count: 1, tone: dots[state] }))}
        />
      </Stack>
      <List label={t('draft.checks.title')}>
        {checks.map((check, at) => (
          <CheckRow key={check.key} check={check} isLast={read === undefined && at === checks.length - 1} />
        ))}
        {read?.second_reader == null ? null : (
          <ListRow
            top
            last
            anchor="second-reader"
            title={t('draft.checks.reader')}
            meta={read.second_reader_reason ?? t('draft.checks.reader_about')}
            trail={
              <Chip state={read.second_reader === 'agreed' ? 'fair' : 'watch'}>
                {t(readers[read.second_reader])}
              </Chip>
            }
          />
        )}
      </List>
    </Card>
  );
}
