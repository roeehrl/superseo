/** One row: what it was, under whose yes, and for a refusal the reason, what it needed and what to do next. */
import {
  type LoginLevel,
  loginLevels,
  type MainRole,
  mainRoleReaches,
  mainRoles,
} from '@superseo/api-contract/manifest/access';
import type { RefusalReason } from '@superseo/api-contract/primitives';
import { isMainOperation, mainOperation } from '@superseo/api-contract/registry';
import { levelWord, needsRole, roleWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import {
  Button,
  Code,
  Col,
  Drawer,
  Eyebrow,
  Facts,
  jsonParts,
  Mono,
  Note,
  Row,
  SectionHead,
  Stack,
  Text,
} from '@superseo/ui';
import { usePlaceOf } from '../../Operations/parts/place.ts';
import { channelWords, OutcomeChip, useHow } from './changes.tsx';
import { type Actor, type AuditRow, actorText } from './filter.ts';
import { useMoment } from './moment.ts';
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

/** What the catalog says of the operation today: the role that it takes, and the screen where a person does it. */
function useLine(name: string) {
  const placeOf = usePlaceOf();
  if (!isMainOperation(name)) return null;
  const { role, screen } = mainOperation(name);
  return { role: role === 'signed_in' ? null : role, place: placeOf(screen) };
}

function Refusal({ row, refusal }: { row: AuditRow; refusal: NonNullable<AuditRow['refusal']> }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const needsOf = useNeeds();
  const line = useLine(row.operation);
  const { reason, needs } = refusal;
  const { caller, call } = row;
  const level = reason === 'level' ? (loginLevels.find(({ key }) => key === needs) ?? null) : null;
  const held = call?.level ?? null;
  const isRoleEnough =
    line?.role == null || caller.role === null ? null : mainRoleReaches(caller.role, line.role);

  const roleSays =
    reason !== 'level' || line?.role == null
      ? null
      : [
          needsRole(locale, line.role),
          isRoleEnough === null || caller.role === null
            ? null
            : t(isRoleEnough ? 'accessLog.one.role_enough' : 'accessLog.one.role_short', {
                name: caller.name,
                role: roleWord(locale, caller.role),
              }),
        ]
          .filter((one) => one !== null)
          .join('. ');

  const open =
    line?.place.href == null
      ? null
      : {
          label: t('accessLog.one.open_screen', { screen: line.place.via ?? line.place.label }),
          href: line.place.href,
          anchor: 'to-screen',
        };
  const catalog = {
    label: t('accessLog.catalog'),
    href: go.to('Operations', { operation: row.operation }),
    anchor: 'to-operation',
  };
  const steps: readonly { says: string; way: typeof catalog | null }[] =
    reason === 'level'
      ? [
          ...(open === null || isRoleEnough === false
            ? []
            : [{ says: t('accessLog.one.next_yourself'), way: open }]),
          {
            says:
              level === null
                ? t('accessLog.one.next_level')
                : level.mainLasts.renews
                  ? t('accessLog.one.next_approve', { level: levelWord(locale, level.key) })
                  : t('accessLog.one.next_approve_ends', {
                      level: levelWord(locale, level.key),
                      length: format.duration(level.mainLasts.hours * 3_600_000),
                    }),
            way: {
              label: t('accessLog.one.logins'),
              href:
                caller.login_id === null
                  ? go.to('AgentLogins')
                  : go.to('AgentLogins', { login: caller.login_id }),
              anchor: 'to-logins',
            },
          },
          { says: t('accessLog.one.next_leave'), way: catalog },
        ]
      : reason === 'role'
        ? [{ says: t('accessLog.one.next_role'), way: catalog }]
        : reason === 'never'
          ? [
              { says: t('accessLog.one.next_never'), way: open },
              { says: t('accessLog.one.next_catalog'), way: catalog },
            ]
          : [{ says: t('accessLog.one.next_other'), way: catalog }];

  return (
    <Note
      state="foul"
      title={
        level !== null && held !== null
          ? t('accessLog.one.refused_level', {
              held: levelWord(locale, held),
              needed: levelWord(locale, level.key),
            })
          : t('accessLog.one.refused')
      }
      anchor="refusal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {[
            t('accessLog.one.nothing_changed'),
            call?.duration_ms == null
              ? null
              : t('accessLog.calls.took', { ms: format.number(call.duration_ms) }),
          ]
            .filter((one) => one !== null)
            .join(' · ')}
        </Text>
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
            ...(reason !== 'level' || held === null
              ? []
              : [
                  {
                    key: 'held',
                    term: t('accessLog.one.held'),
                    value: levelWord(locale, held),
                  },
                ]),
            ...(roleSays === null
              ? []
              : [{ key: 'role', term: t('accessLog.one.needed_role'), value: roleSays }]),
          ]}
        />
        <Eyebrow>{t('accessLog.one.next')}</Eyebrow>
        <Col gap={8}>
          {steps.map(({ says, way }) => (
            <Row key={says} wrap gap={8} justify="spread">
              <Text size="small" grow>
                {says}
              </Text>
              {way === null ? null : (
                <Button label={way.label} size="small" anchor={way.anchor} href={way.href} />
              )}
            </Row>
          ))}
        </Col>
      </Stack>
    </Note>
  );
}

function TheRow({ row }: { row: AuditRow }) {
  const { t, format, locale } = useWords();
  const { zone, withSeconds } = useMoment();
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
          {
            key: 'when',
            term: t('accessLog.one.when'),
            value: `${format.day(row.at)}, ${withSeconds(row.at)} ${zone}`,
          },
          { key: 'who', term: t('accessLog.one.who'), value: caller.name },
          ...(through === null || caller.kind === 'person'
            ? []
            : [{ key: 'through', term: t('accessLog.one.through'), value: through }]),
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
                        <RecordLink kind={record.kind} id={record.id} anchor="to-record">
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
