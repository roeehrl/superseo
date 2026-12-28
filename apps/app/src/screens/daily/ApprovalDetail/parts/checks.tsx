/** The eight checks on the version that is bound, and under them what the second reader said of it. */
import { stateWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Chip, Col, Link, List, ListRow, Mono, Note, Stack, Text } from '@superseo/ui';
import type { Request } from './request.ts';

const { useGo } = screenHooks('ApprovalDetail');

type Check = Request['check_results'][number];

const colour = {
  pending: 'plain',
  pass: 'fair',
  warn: 'watch',
  fail: 'foul',
  not_run: 'watch',
  overridden: 'watch',
  stale: 'plain',
} as const satisfies Record<Check['state'], 'plain' | 'fair' | 'watch' | 'foul'>;

const separator = ' · ';

function useFlags() {
  const { t, format } = useWords();
  return (check: Check) =>
    check.problems.flatMap(({ accepted, words, reason }) =>
      accepted === null
        ? []
        : [
            {
              key: `${check.key} ${words}`,
              check: check.name,
              finding: reason,
              said: accepted.reason,
              who: t('approvalDetail.checks.accepted', {
                name: accepted.by?.name ?? t('approvalDetail.somebody'),
                at: format.dateTime(accepted.at),
              }),
            },
          ],
    );
}

/** Each flag that a person accepted, with who and why. It stands over the buttons. */
export function Overridden({ request }: { request: Request }) {
  const { t } = useWords();
  const flagsOf = useFlags();
  const flags = request.check_results.flatMap(flagsOf);
  if (flags.length === 0) return null;
  return (
    <Note
      state="watch"
      icon="flag"
      title={t('approvalDetail.checks.overridden', { count: flags.length })}
      anchor="overridden"
    >
      <Stack gap={8}>
        {flags.map(({ key, check, finding, said, who }) => (
          <Col key={key} gap={2}>
            <Text size="small">{[check, finding].join(separator)}</Text>
            <Text size="small" weight={600}>
              {said}
            </Text>
            <Text size="tiny" tone="faint">
              {who}
            </Text>
          </Col>
        ))}
      </Stack>
    </Note>
  );
}

function SecondReader({ request }: { request: Request }) {
  const { t } = useWords();
  const { second_reader: reading, checks } = request;
  if (reading === null) return null;
  const { said, reason, words } = reading;
  const agreed = said === 'agreed';
  const title =
    checks === null
      ? t(agreed ? 'approvalDetail.reader.agreed_alone' : 'approvalDetail.reader.disagreed_alone')
      : t(agreed ? 'approvalDetail.reader.agreed' : 'approvalDetail.reader.disagreed', {
          passed: checks.passed,
          of: checks.of,
        });
  return (
    <Note
      state={agreed ? 'fair' : 'watch'}
      icon="eye"
      title={said === 'agreed' || said === 'disagreed' ? title : t('approvalDetail.reader.other')}
      anchor="second-reader"
    >
      <Stack gap={4}>
        {reason === null ? null : <Text size="small">{reason}</Text>}
        {words.length === 0 ? null : (
          <Text size="small" tone="dim">
            {t('approvalDetail.reader.words', { words: words.join(separator) })}
          </Text>
        )}
      </Stack>
    </Note>
  );
}

const defaultCheckNotes = {
  mechanical: 'approvalDetail.checks.note.mechanical',
  fact_sheet: 'approvalDetail.checks.note.fact_sheet',
  never_say: 'approvalDetail.checks.note.never_say',
  rulebook: 'approvalDetail.checks.note.rulebook',
  disclosure: 'approvalDetail.checks.note.disclosure',
  links: 'approvalDetail.checks.note.links',
  freshness: 'approvalDetail.checks.note.freshness',
  pacing: 'approvalDetail.checks.note.pacing',
  account_rules: 'approvalDetail.checks.note.account_rules',
  second_reader: 'approvalDetail.checks.note.second_reader',
  language: 'approvalDetail.checks.note.language',
  duplicates: 'approvalDetail.checks.note.duplicates',
} as const;

function noteForCheck(
  key: string,
  state: Check['state'],
  why: string | null,
  t: (
    k: (typeof defaultCheckNotes)[keyof typeof defaultCheckNotes] | 'approvalDetail.checks.note.passed',
  ) => string,
): string | null {
  const trimmed = why?.trim() ?? '';
  if (trimmed !== '' && !/^nothing found\.?$/i.test(trimmed)) return why;
  if (state !== 'pass') return why;
  const known = defaultCheckNotes[key as keyof typeof defaultCheckNotes];
  return known !== undefined ? t(known) : trimmed === '' ? null : why;
}

export function Checks({ request }: { request: Request }) {
  const { t, locale, format } = useWords();
  const go = useGo();
  const { check_results: results, checks, draft_id } = request;
  if (results.length === 0 && request.second_reader === null) return null;
  return (
    <Card
      title={t('approvalDetail.checks.title')}
      note={
        checks === null
          ? undefined
          : t('approvalDetail.checks.passed', { passed: checks.passed, of: checks.of })
      }
      body="flush"
      footer={
        draft_id === null ? undefined : (
          <Link size="small" href={go.to('Draft', { draft: draft_id })}>
            {t('approvalDetail.checks.draft')}
          </Link>
        )
      }
    >
      <List label={t('approvalDetail.checks.title')}>
        {results.map(({ key, number, name, state, why, problems, retry_at }, index) => {
          const detail = noteForCheck(key, state, why, (k) => t(k));
          return (
            <ListRow
              key={key}
              anchor={`check-${number}`}
              lead={<Mono size="tiny">{format.number(number)}</Mono>}
              title={name}
              last={index === results.length - 1}
              trail={<Chip state={colour[state]}>{stateWord(locale, 'guardrail_checks', state)}</Chip>}
            >
              {detail === null && retry_at === null && problems.length === 0 ? null : (
                <Stack gap={4}>
                  {detail === null ? null : (
                    <Text size="small" tone="dim">
                      {detail}
                    </Text>
                  )}
                  {retry_at === null ? null : (
                    <Text size="small" tone="dim">
                      {t('approvalDetail.checks.again', { at: format.dateTime(retry_at) })}
                    </Text>
                  )}
                  {problems.map(({ flag, words, reason }) => (
                    <Text key={`${flag} ${words}`} size="small">
                      {words === '' ? reason : t('approvalDetail.checks.problem', { words, reason })}
                    </Text>
                  ))}
                </Stack>
              )}
            </ListRow>
          );
        })}
      </List>
      <SecondReader request={request} />
    </Card>
  );
}
