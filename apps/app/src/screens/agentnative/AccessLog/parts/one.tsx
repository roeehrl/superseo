/** One row: what it was, under whose yes, and for a refusal the reason, what it needed and what to do next. */
import {
  type LoginLevel,
  loginLevels,
  type MainRole,
  mainRoles,
} from '@superseo/api-contract/manifest/access';
import type { RefusalReason } from '@superseo/api-contract/primitives';
import { levelWord, needsRole, roleWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import {
  Button,
  Code,
  Col,
  Drawer,
  Facts,
  jsonParts,
  Mono,
  Note,
  Row,
  SectionHead,
  Stack,
  Text,
} from '@superseo/ui';
import { channelWords, OutcomeChip, useHow } from './changes.tsx';
import { type Actor, type AuditRow, actorText } from './filter.ts';
import { useThrough } from './who.tsx';

const { useReadPages, useParams, useGo } = screenHooks('AccessLog');

export const refusalWords = {
  level: 'accessLog.refusal.level',
  role: 'accessLog.refusal.role',
  never: 'accessLog.refusal.never',
  state: 'accessLog.refusal.state',
  guardrail: 'accessLog.refusal.guardrail',
  limit: 'accessLog.refusal.limit',
  budget: 'accessLog.refusal.budget',
  switch: 'accessLog.refusal.switch',
  scope: 'accessLog.refusal.scope',
  expired: 'accessLog.refusal.expired',
  invalid: 'accessLog.refusal.invalid',
  not_found: 'accessLog.refusal.not_found',
} as const satisfies Record<RefusalReason, string>;

/** The kinds that have a screen: the log says `draft`, and a link takes the table, `drafts`. */
const tables: Readonly<Record<string, string>> = {
  approval: 'approvals',
  standing_approval: 'standing_approvals',
  draft: 'drafts',
  placement: 'placements',
  thread: 'threads',
  chat_thread: 'chat_threads',
  lead: 'leads',
  sequence: 'sequences',
  mailbox: 'mailboxes',
  opportunity: 'opportunities',
  insight: 'insights',
  revision: 'revisions',
  lesson: 'lessons',
  knowledge_item: 'knowledge_items',
  run: 'runs',
  venue: 'venues',
  browser_session: 'browser_sessions',
  connection: 'connections',
  account: 'accounts',
};

/** The level or the role by its name, and anything else as the server wrote it. */
export function useNeeds(): (needs: string) => string {
  const { t, locale } = useWords();
  return (needs) => {
    if (loginLevels.some(({ key }) => key === needs))
      return t('accessLog.one.needed_level', { level: levelWord(locale, needs as LoginLevel) });
    if (mainRoles.some(({ key }) => key === needs)) return needsRole(locale, needs as MainRole);
    return needs;
  };
}

export function OneRow() {
  const { t } = useWords();
  const [{ call }, setParams] = useParams();
  const read = useReadPages('org.audit_list', call === null ? null : { id: call, limit: 1 }, { events: [] });
  const [row] = read.items;
  return (
    <Drawer
      open={call !== null}
      onClose={() => setParams({ call: null })}
      eyebrow={row === undefined ? undefined : t('accessLog.one.title')}
      title={row?.operation ?? t('accessLog.one.title')}
      closeLabel={t('accessLog.close')}
      width="wide"
      anchor="one-row"
    >
      <ListReading
        read={read}
        empty={<Note state="watch" title={t('accessLog.one.gone')} anchor="not-here" />}
      >
        {([one]) => (one === undefined ? null : <TheRow row={one} />)}
      </ListReading>
    </Drawer>
  );
}

function Refusal({ row, refusal }: { row: AuditRow; refusal: NonNullable<AuditRow['refusal']> }) {
  const { t } = useWords();
  const go = useGo();
  const needsOf = useNeeds();
  const { reason, needs } = refusal;
  const next =
    reason === 'level'
      ? 'accessLog.one.next_level'
      : reason === 'role'
        ? 'accessLog.one.next_role'
        : reason === 'never'
          ? 'accessLog.one.next_never'
          : 'accessLog.one.next_other';
  return (
    <Note state="foul" title={t('accessLog.one.refused')} anchor="refusal">
      <Stack gap={12}>
        <Facts
          items={[
            {
              key: 'reason',
              term: t('accessLog.one.reason'),
              value: (
                <Col gap={2}>
                  <Mono size="small">{reason}</Mono>
                  <Text size="small">{t(refusalWords[reason])}</Text>
                </Col>
              ),
            },
            ...(needs === null
              ? []
              : [{ key: 'needed', term: t('accessLog.one.needed'), value: needsOf(needs) }]),
            { key: 'next', term: t('accessLog.one.next'), value: t(next) },
          ]}
        />
        <Row wrap gap={8}>
          {reason === 'level' ? (
            <Button
              label={t('accessLog.one.logins')}
              size="small"
              anchor="to-logins"
              href={
                row.caller.login_id === null
                  ? go.to('AgentLogins')
                  : go.to('AgentLogins', { login: row.caller.login_id })
              }
            />
          ) : null}
          <Button
            label={t('accessLog.catalog')}
            size="small"
            anchor="to-operation"
            href={go.to('Operations', { operation: row.operation })}
          />
        </Row>
      </Stack>
    </Note>
  );
}

function TheRow({ row }: { row: AuditRow }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [, setParams] = useParams();
  const how = useHow()(row);
  const through = useThrough()(row.caller);
  const { caller, record, approval, channel } = row;
  const kindOfType = caller.agent_type;
  const only: readonly { key: string; label: string; actor: Actor | null }[] = [
    {
      key: 'member',
      label: t('accessLog.one.only_member'),
      actor: caller.membership_id === null ? null : { by: 'member', value: caller.membership_id },
    },
    {
      key: 'login',
      label: t('accessLog.one.only_login'),
      actor: caller.login_id === null ? null : { by: 'login', value: caller.login_id },
    },
    {
      key: 'type',
      label: t('accessLog.one.only_type'),
      actor: kindOfType === null ? null : ({ by: 'type', value: kindOfType } as Actor),
    },
    {
      key: 'run',
      label: t('accessLog.one.only_run'),
      actor: caller.run_id === null ? null : { by: 'run', value: caller.run_id },
    },
  ];
  return (
    <Stack gap={24}>
      {row.refusal === null ? null : <Refusal row={row} refusal={row.refusal} />}
      <Facts
        items={[
          { key: 'when', term: t('accessLog.one.when'), value: format.dateTime(row.at) },
          { key: 'who', term: t('accessLog.one.who'), value: caller.name },
          ...(through === null ? [] : [{ key: 'through', term: t('accessLog.one.through'), value: through }]),
          ...(caller.role === null
            ? []
            : [{ key: 'role', term: t('accessLog.one.role'), value: roleWord(locale, caller.role) }]),
          {
            key: 'from',
            term: t('accessLog.changes.from'),
            value: t(channel === null ? 'accessLog.channel.none' : channelWords[channel]),
          },
          {
            key: 'effect',
            term: t('accessLog.changes.effect'),
            value: row.effect === null ? null : <Mono size="small">{row.effect}</Mono>,
          },
          {
            key: 'outcome',
            term: t('accessLog.one.outcome'),
            value: (
              <Row wrap gap={8}>
                <OutcomeChip outcome={row.outcome} />
                {row.refusal !== null || how === null ? null : <Text size="small">{how}</Text>}
              </Row>
            ),
          },
          ...(record === null
            ? []
            : [
                {
                  key: 'record',
                  term: t('accessLog.one.record'),
                  value: (
                    <Row wrap gap={8}>
                      {record.id === null ? (
                        <Text>{record.name}</Text>
                      ) : (
                        <RecordLink
                          kind={tables[record.kind] ?? record.kind}
                          id={record.id}
                          anchor="to-record"
                        >
                          {record.name === '' ? record.kind : record.name}
                        </RecordLink>
                      )}
                      <Mono size="small">{record.kind}</Mono>
                    </Row>
                  ),
                },
              ]),
          ...(approval === null
            ? []
            : [
                {
                  key: 'approval',
                  term: t('accessLog.one.approval'),
                  value: (
                    <Row wrap gap={12}>
                      {approval.approval_id === null ? null : (
                        <RecordLink kind="approvals" id={approval.approval_id} anchor="to-approval">
                          {t('accessLog.one.open_approval')}
                        </RecordLink>
                      )}
                      {approval.standing_approval_id === null ? null : (
                        <RecordLink
                          kind="standing_approvals"
                          id={approval.standing_approval_id}
                          anchor="to-standing"
                        >
                          {t('accessLog.one.open_standing')}
                        </RecordLink>
                      )}
                    </Row>
                  ),
                },
              ]),
          ...(row.reason === null
            ? []
            : [{ key: 'typed', term: t('accessLog.one.typed'), value: row.reason }]),
        ].filter(({ value }) => value !== null)}
      />
      <Row wrap gap={8}>
        {caller.run_id === null ? null : (
          <Button
            label={t('accessLog.who.run')}
            size="small"
            anchor="to-run"
            href={go.to('RunDetail', { run: caller.run_id })}
          />
        )}
        {caller.login_id === null || row.refusal?.reason === 'level' ? null : (
          <Button
            label={t('accessLog.calls.login')}
            size="small"
            anchor="to-login"
            href={go.to('AgentLogins', { login: caller.login_id })}
          />
        )}
        {row.refusal !== null ? null : (
          <Button
            label={t('accessLog.catalog')}
            size="small"
            anchor="to-operation"
            href={go.to('Operations', { operation: row.operation })}
          />
        )}
      </Row>
      {only.every(({ actor }) => actor === null) ? null : (
        <Col gap={8}>
          <Text size="small" weight={600}>
            {t('accessLog.one.narrow')}
          </Text>
          <Row wrap gap={8}>
            {only.map(({ key, label, actor }) =>
              actor === null ? null : (
                <Button
                  key={key}
                  label={label}
                  size="small"
                  icon="filter"
                  anchor={`only-${key}`}
                  onPress={() => setParams({ actor: actorText(actor), call: null }, { push: true })}
                />
              ),
            )}
          </Row>
        </Col>
      )}
      {Object.keys(row.details).length === 0 ? null : (
        <Stack gap={8}>
          <SectionHead title={t('accessLog.one.details')} level={3} />
          <Text size="small" tone="dim">
            {t('accessLog.one.details_note')}
          </Text>
          <Code label={t('accessLog.one.details')} maxHeight={280}>
            {jsonParts(row.details)}
          </Code>
        </Stack>
      )}
    </Stack>
  );
}
