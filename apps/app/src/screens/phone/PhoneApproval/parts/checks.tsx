/**
 * The eight checks in their order, what the second reader said, and the version that the draft has moved on to.
 * Chapter 18b section 6.2.
 */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ActorName } from '@superseo/screens/records';
import { Card, Chip, Col, Link, List, ListRow, Mono, Note, Row, Stack, Text } from '@superseo/ui';
import { type Request, separator } from './request.ts';

const { useRead, useGo } = screenHooks('PhoneApproval');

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

function OneCheck({ check, last }: { check: Check; last: boolean }) {
  const { t, format, locale } = useWords();
  const { number, name, state, why, retry_at, problems } = check;
  const lines = [
    ...(why === null ? [] : [why]),
    ...(retry_at === null ? [] : [t('phoneApproval.checks.again', { at: format.dateTime(retry_at) })]),
    ...problems.flatMap(({ words, reason, accepted }) => [
      words === '' ? reason : t('phoneApproval.checks.problem', { words, reason }),
      ...(accepted === null
        ? []
        : [
            t('phoneApproval.checks.accepted', {
              name: accepted.by?.name ?? t('phoneApproval.somebody'),
              at: format.dateTime(accepted.at),
              reason: accepted.reason,
            }),
          ]),
    ]),
  ];
  return (
    <ListRow
      anchor={`check-${number}`}
      lead={<Mono size="tiny">{format.number(number)}</Mono>}
      title={name}
      last={last}
      trail={<Chip state={colour[state]}>{stateWord(locale, 'guardrail_checks', state)}</Chip>}
    >
      {lines.length === 0 ? null : (
        <Col gap={2}>
          {lines.map((line) => (
            <Text key={line} size="small" tone="dim">
              {line}
            </Text>
          ))}
        </Col>
      )}
    </ListRow>
  );
}

const readers = {
  agreed: 'phoneApproval.reader.agreed',
  disagreed: 'phoneApproval.reader.disagreed',
  not_run: 'phoneApproval.reader.other',
} as const satisfies Record<NonNullable<Request['second_reader']>['said'], string>;

function SecondReader({ reading }: { reading: NonNullable<Request['second_reader']> }) {
  const { t } = useWords();
  const { said, reason, words } = reading;
  return (
    <Note
      state={said === 'agreed' ? 'fair' : 'watch'}
      icon="eye"
      title={t(readers[said])}
      anchor="second-reader"
    >
      <Col gap={4}>
        {reason === null ? null : <Text size="small">{reason}</Text>}
        {words.length === 0 ? null : (
          <Text size="small" tone="dim">
            {t('phoneApproval.reader.words', { words: words.join(separator) })}
          </Text>
        )}
      </Col>
    </Note>
  );
}

export function Checks({ request }: { request: Request }) {
  const { t } = useWords();
  const go = useGo();
  const { check_results: results, checks, draft_id, second_reader: reading } = request;
  if (results.length === 0 && reading === null) return null;
  return (
    <Card
      title={t('phoneApproval.checks.title')}
      level={2}
      anchor="checks"
      body="flush"
      note={
        checks === null
          ? undefined
          : t('phoneApproval.checks.passed', { passed: checks.passed, of: checks.of })
      }
      footer={
        draft_id === null ? undefined : (
          <Link size="small" href={go.to('Draft', { draft: draft_id })}>
            {t('phoneApproval.checks.draft')}
          </Link>
        )
      }
    >
      <List label={t('phoneApproval.checks.title')}>
        {results.map((check, index) => (
          <OneCheck key={check.key} check={check} last={index === results.length - 1} />
        ))}
      </List>
      {reading === null ? null : <SecondReader reading={reading} />}
    </Card>
  );
}

type CheckState = DataOf<'main', 'draft.get'>['versions'][number]['check_state'];
const checked = {
  checking: 'phoneApproval.newer.checking',
  passed: 'phoneApproval.newer.passed',
  flagged: 'phoneApproval.newer.flagged',
  not_run: 'phoneApproval.newer.not_run',
} as const satisfies Record<CheckState, string>;

/** The draft moved on after the request: who wrote the newer version, and whether it passed. */
export function Newer({ request }: { request: Request }) {
  const { t } = useWords();
  const go = useGo();
  const { newer_version: newer, draft_id, draft_version } = request;
  const read = useRead('draft.get', newer === null || draft_id === null ? null : { draft_id }, {
    events: ['draft.*'],
  });
  if (newer === null || draft_id === null) return null;
  return (
    <Note
      state="watch"
      icon="edit"
      title={t('phoneApproval.newer.title', { version: newer.version })}
      anchor="newer-version"
    >
      <Stack gap={8}>
        {draft_version === null ? null : (
          <Text size="small">{t('phoneApproval.newer.about', { bound: draft_version })}</Text>
        )}
        <Reading read={read}>
          {({ versions }) => {
            const version = versions.find(({ id }) => id === newer.id);
            return version === undefined ? null : (
              <Row wrap gap={8}>
                {version.author === null ? null : (
                  <ActorName actor={version.author} isAgent={version.author_kind === 'platform_agent'} />
                )}
                <Chip state={version.check_state === 'passed' ? 'fair' : 'watch'}>
                  {t(checked[version.check_state])}
                </Chip>
              </Row>
            );
          }}
        </Reading>
        <Link size="small" href={go.to('Draft', { draft: draft_id, version: String(newer.version) })}>
          {t('phoneApproval.newer.open')}
        </Link>
      </Stack>
    </Note>
  );
}
