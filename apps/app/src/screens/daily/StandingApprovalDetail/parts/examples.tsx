/** 3. Three drafts made under the scope, each whole, with its eight checks and what the second reader said. */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import { checkWord, stateWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import type { OutsideTexts } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { Card, Chip, Col, Cols, Facts, Link, Note, Row, SectionHead, Stack, Text } from '@superseo/ui';
import { type Detail, plain, refresh } from './detail.ts';

const { useAct, useGo } = screenHooks('StandingApprovalDetail');

type Example = Detail['examples'][number];
type Checks = readonly Pick<Example['checks'][number], 'check' | 'stands'>[];

export const readerWords = {
  agreed: 'standingApprovalDetail.reader.agreed',
  disagreed: 'standingApprovalDetail.reader.disagreed',
  not_run: 'standingApprovalDetail.reader.not_run',
} as const satisfies Record<NonNullable<Example['second_reader']>['said'], string>;

/** "8 of 8 checks", each one that did not pass by its name, and the second reader with its reason. */
export function Checked({ checks, reader }: { checks: Checks; reader: Example['second_reader'] }) {
  const { t, format, locale } = useWords();
  const passed = checks.filter(({ stands }) => stands === 'pass').length;
  const others = checks.filter(({ stands }) => stands !== 'pass');
  return (
    <Stack gap={8}>
      <Row wrap>
        {checks.length === 0 ? null : (
          <Chip state={others.length === 0 ? 'fair' : 'foul'}>
            {t('standingApprovalDetail.checks.passed', {
              passed: format.number(passed),
              of: format.number(checks.length),
            })}
          </Chip>
        )}
        <Chip state={reader?.said === 'agreed' ? 'fair' : reader?.said === 'disagreed' ? 'foul' : 'plain'}>
          {t(reader === null ? 'standingApprovalDetail.reader.not_asked' : readerWords[reader.said])}
        </Chip>
      </Row>
      {others.map(({ check, stands }) => (
        <Text key={check} size="small">
          {`${checkWord(locale, check)}: ${stateWord(locale, 'guardrail_checks', stands)}`}
        </Text>
      ))}
      {reader === null || reader.reason === null ? null : (
        <Text size="small" tone="dim">
          {reader.reason}
        </Text>
      )}
    </Stack>
  );
}

const shownValue = (value: unknown): string =>
  typeof value === 'string' ? value : value === null || value === undefined ? '' : JSON.stringify(value);

function One({ example, n, outside }: { example: Example; n: number; outside: OutsideTexts }) {
  const { t, format } = useWords();
  const go = useGo();
  const fields = Object.entries(example.fields ?? {});
  const answerNote =
    example.answers?.source === undefined || example.answers.source === null
      ? undefined
      : outside.find((entry) => entry.source === example.answers?.source);
  const to = example.to;
  return (
    <Card
      title={example.title}
      anchor={`example-${n}`}
      footer={
        <Link href={go.to('Draft', { draft: example.draft_id, version: String(example.version) })}>
          {t('standingApprovalDetail.examples.open_name', { n: format.number(n) })}
        </Link>
      }
    >
      <Stack gap={12}>
        {to === null && example.subject === null ? null : (
          <Facts
            items={[
              ...(to === null
                ? []
                : [
                    {
                      key: 'to',
                      term: t('standingApprovalDetail.examples.to'),
                      value:
                        to.address === null ? `${to.name} (${to.lead.name})` : `${to.name} <${to.address}>`,
                    },
                  ]),
              ...(example.subject === null
                ? []
                : [
                    {
                      key: 'subject',
                      term: t('standingApprovalDetail.examples.subject'),
                      value: example.subject,
                    },
                  ]),
            ]}
          />
        )}
        {example.answers === null ? null : (
          <Col gap={4}>
            <Text size="small" weight={600}>
              {t('standingApprovalDetail.examples.answers')}
            </Text>
            {example.answers.stars === null ? null : (
              <Text size="small" tone="dim">
                {t('standingApprovalDetail.examples.answers_stars', { count: example.answers.stars })}
              </Text>
            )}
            {answerNote === undefined ? null : <Outside text={answerNote} />}
            {example.answers.url === null ? null : (
              <Link href={example.answers.url}>{t('standingApprovalDetail.examples.open_post')}</Link>
            )}
          </Col>
        )}
        {example.body === null ? null : <Text selectable>{example.body}</Text>}
        {fields.length === 0 ? null : (
          <Facts
            items={fields.map(([key, value]) => ({ key, term: plain(key), value: shownValue(value) }))}
          />
        )}
        {example.body === null && fields.length === 0 ? (
          <Text tone="dim">{t('standingApprovalDetail.examples.no_text')}</Text>
        ) : null}
        <Checked checks={example.checks} reader={example.second_reader} />
      </Stack>
    </Card>
  );
}

/** Proposing the very same scope again takes up the drafts that were made since. */
function TakeUp({ detail, missing }: { detail: Detail; missing: number }) {
  const { t } = useWords();
  const act = useAct('standing.propose', { refresh });
  const { product_id, scope } = detail;
  return (
    <Note
      state="watch"
      title={t('standingApprovalDetail.examples.missing', { count: missing })}
      anchor="examples-missing"
      actions={
        product_id === null ? null : (
          <ActButton
            act={act}
            input={{
              product_id,
              kind: detail.kind,
              venue_id: detail.venue_id,
              account_id: detail.account_id,
              mailbox_id: detail.mailbox_id,
              route: detail.route,
              scope,
              caps: detail.caps,
              budget_cents: detail.budget_cents,
              ends_at: detail.ends_at,
              hold_minutes: detail.hold_minutes,
              reason: detail.proposed.reason,
            }}
            label={t('standingApprovalDetail.examples.take_up')}
            done={t('standingApprovalDetail.examples.taken')}
            size="small"
            anchor="take-up"
          />
        )
      }
    />
  );
}

export function Examples({ detail, outside }: { detail: Detail; outside: OutsideTexts }) {
  const { t } = useWords();
  const { examples } = detail;
  const missing = detail.state === 'proposed' ? Math.max(0, standingLimits.examples - examples.length) : 0;
  return (
    <Stack gap={12}>
      <SectionHead title={t('standingApprovalDetail.examples.title')} index="03" />
      <Text tone="dim">
        {t(
          examples.length === 0
            ? 'standingApprovalDetail.examples.none'
            : 'standingApprovalDetail.examples.about',
        )}
      </Text>
      {missing === 0 ? null : <TakeUp detail={detail} missing={missing} />}
      {examples.length === 0 ? null : (
        <Cols min={340}>
          {examples.map((example, place) => (
            <One key={example.id} example={example} n={place + 1} outside={outside} />
          ))}
        </Cols>
      )}
    </Stack>
  );
}
