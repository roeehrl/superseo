/** One line of the registry: what it takes, how an agent calls it, and where it shows. Chapter 18b sections 4.3 and 4.7. */
import { levelWord, neverReasonWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import { answersOf, callOf, type JsonSchema, PrintedCallCode } from '@superseo/screens/call';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Code,
  Col,
  Drawer,
  Empty,
  Facts,
  jsonParts,
  Mono,
  Note,
  Row,
  SectionHead,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { EffectTag } from './counts.tsx';
import { releaseWords } from './line.ts';
import { useRoleWords } from './lines.tsx';
import { usePlaceOf } from './place.ts';
import { aboutInWords, exampleOf, fieldsOf, type InputField, typeInWords } from './schema.ts';

const { useRead, useParams } = screenHooks('Operations');

type Detail = DataOf<'main', 'mcp.operation_get'>;

export function OneOperation() {
  const { t } = useWords();
  const [{ operation }, setParams] = useParams();
  const read = useRead('mcp.operation_get', operation === null ? null : { name: operation }, { events: [] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open={operation !== null}
      onClose={() => setParams({ operation: null })}
      title={operation ?? ''}
      lead={read.state === 'ready' ? read.data.sentence : undefined}
      closeLabel={t('operations.one.close')}
      width="wide"
      anchor="operation"
    >
      {isGone ? (
        <Note state="watch" title={t('operations.one.not_here')} anchor="not-here" />
      ) : (
        <Reading read={read}>{(line) => <Line line={line} />}</Reading>
      )}
    </Drawer>
  );
}

function Line({ line }: { line: Detail }) {
  const { t, locale } = useWords();
  const { app } = useEngine();
  const placeOf = usePlaceOf();
  const roleOf = useRoleWords();
  const schema = line.input_schema as JsonSchema;
  const example = exampleOf(schema, line.effect === 'READ' ? null : `${line.group}_id`);
  const call = callOf({ server: app.server, line, input: example, secret: t('call.secret') });
  const place = placeOf(line.screen);
  const fields = fieldsOf(schema);
  /** The schema asks for none of them by itself, and a change of nothing is no call to copy. */
  const isOpenEnded = fields.length > 0 && !fields.some(({ isNeeded }) => isNeeded) && line.effect !== 'READ';
  return (
    <Stack gap={24}>
      <Row wrap gap={8}>
        <EffectTag effect={line.effect} />
        <Tag>{t(releaseWords[line.release])}</Tag>
        <Tag look={line.never === null ? 'plain' : 'ink'}>
          {t(line.never === null ? 'call.agents_yes' : 'call.agents_never')}
        </Tag>
      </Row>
      <Facts
        items={[
          {
            key: 'route',
            term: t('operations.one.route'),
            value: <Mono size="small">{`${line.method} ${line.path}`}</Mono>,
          },
          { key: 'role', term: t('operations.line.role'), value: roleOf(line) },
          ...(line.level === null
            ? []
            : [{ key: 'level', term: t('operations.one.level'), value: levelWord(locale, line.level) }]),
          ...(line.workflow_tools.length === 0
            ? []
            : [
                {
                  key: 'tools',
                  term: t('operations.one.workflow'),
                  value: (
                    <Col gap={2}>
                      {line.workflow_tools.map((tool) => (
                        <Mono key={tool} size="small">
                          {tool}
                        </Mono>
                      ))}
                    </Col>
                  ),
                },
              ]),
          ...(line.calls === undefined
            ? []
            : [
                {
                  key: 'calls',
                  term: t('operations.one.calls'),
                  value: <Calls calls={line.calls} />,
                },
              ]),
        ]}
      />
      <Col gap={8}>
        <Text weight={600}>{t('operations.line.screen')}</Text>
        {place.href === null ? (
          <Text tone="dim">{place.label}</Text>
        ) : (
          <Row wrap gap={8}>
            <Text>{place.label}</Text>
            <Button
              label={
                place.via === null
                  ? t('operations.one.open')
                  : t('operations.one.open_via', { screen: place.via })
              }
              size="small"
              iconEnd="arrow"
              anchor="open-screen"
              href={place.href}
            />
          </Row>
        )}
      </Col>
      <Takes fields={fields} />
      {line.never !== null ? (
        <Note state="watch" icon="lock" title={t('operations.one.never')} anchor="never-why">
          {neverReasonWord(locale, line.never.reason)}
        </Note>
      ) : call === null ? null : (
        <Stack gap={12}>
          <SectionHead title={t('operations.one.call')} level={3} />
          <Text size="small" tone="dim">
            {t(isOpenEnded ? 'operations.one.call_some' : 'operations.one.call_about')}
          </Text>
          <PrintedCallCode call={call} label={t('operations.one.call')} />
        </Stack>
      )}
      <Stack gap={12}>
        <SectionHead title={t('call.answer')} level={3} />
        {answersOf({ line, inRole: line.in_role }).map(({ key, body }) => (
          <Col key={key} gap={4}>
            {said[key] === null ? null : (
              <Text size="small" tone="dim">
                {t(said[key])}
              </Text>
            )}
            <Code label={said[key] === null ? t('call.answer') : t(said[key])} dark maxHeight={280}>
              {jsonParts(body)}
            </Code>
          </Col>
        ))}
      </Stack>
    </Stack>
  );
}

const callers = {
  person: 'operations.calls.person',
  person_agent: 'operations.calls.person_agent',
  platform_agent: 'operations.calls.platform_agent',
  job: 'operations.calls.job',
  support: 'operations.calls.support',
} as const satisfies Record<NonNullable<Detail['calls']>['by_caller'][number]['kind'], string>;

/** For whoever may read the whole log. An ordinary read by a person is not kept, and is not shown as none. */
function Calls({ calls: { total, by_caller, counts_people } }: { calls: NonNullable<Detail['calls']> }) {
  const { t } = useWords();
  return (
    <Col gap={2} anchor="calls" label={t('operations.one.calls')}>
      <Text weight={600}>{t('operations.calls.total', { count: total })}</Text>
      {by_caller.length === 0 ? null : (
        <Text size="small" tone="dim">
          {by_caller.map(({ kind, count }) => t(callers[kind], { count })).join(' · ')}
        </Text>
      )}
      {counts_people ? null : (
        <Text size="small" tone="dim">
          {t('operations.calls.no_people')}
        </Text>
      )}
    </Col>
  );
}

/** What stands over each answer that the line can give. */
const said = {
  answer: null,
  role: null,
  never: null,
  first: 'call.answer_first',
  confirmed: 'call.answer_confirmed',
  waits: 'call.nothing_out',
  released: 'call.inside_standing',
} as const satisfies Record<ReturnType<typeof answersOf>[number]['key'], string | null>;

function Takes({ fields }: { fields: readonly InputField[] }) {
  const { t, format } = useWords();
  return (
    <Stack gap={12}>
      <SectionHead title={t('operations.one.input')} level={3} />
      <Text size="small" tone="dim">
        {t('operations.one.input_note')}
      </Text>
      <Table
        label={t('operations.one.input')}
        dense
        rows={fields}
        keyOf={({ name }) => name}
        empty={<Empty>{t('operations.one.no_input')}</Empty>}
        columns={[
          {
            key: 'field',
            head: t('operations.one.field'),
            share: 1.3,
            text: ({ name }) => name,
            cell: ({ name }) => <Mono size="small">{name}</Mono>,
          },
          {
            key: 'type',
            head: t('operations.one.type'),
            share: 1.5,
            cell: ({ schema }) => typeInWords(schema, t),
          },
          {
            key: 'needed',
            head: t('operations.one.needed'),
            cell: ({ isNeeded }) => t(isNeeded ? 'operations.one.is_needed' : 'operations.one.is_optional'),
          },
          {
            key: 'about',
            head: t('operations.one.about'),
            share: 2,
            cell: ({ schema }) => aboutInWords(schema, t, format),
          },
        ]}
      />
      <Text size="small" tone="faint">
        {t('operations.one.organization')}
      </Text>
    </Stack>
  );
}
