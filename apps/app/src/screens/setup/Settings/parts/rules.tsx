/** Approver rule, backup person, request expiry, default wait link, standing & agent logins summary. Chapter 18b section 3.4. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Field,
  Input,
  Link,
  Note,
  Radios,
  Row,
  Select,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import type { Member } from './people.tsx';

const { useRead, useReadPages, useAct, useGo } = screenHooks('Settings');

type SettingsData = DataOf<'main', 'settings.get'>;
type ApproverRule = SettingsData['approver_rule'];

const ruleKeys = ['any_member', 'admins', 'account_owner'] as const satisfies readonly ApproverRule[];
const ruleWords = {
  any_member: {
    label: 'settings.approver.option.any_member',
    about: 'settings.approver.option.any_member.about',
  },
  admins: {
    label: 'settings.approver.option.admins',
    about: 'settings.approver.option.admins.about',
  },
  account_owner: {
    label: 'settings.approver.option.account_owner',
    about: 'settings.approver.option.account_owner.about',
  },
} as const satisfies Record<ApproverRule, { label: string; about: string }>;

const loginLevelWords = {
  read_only: 'settings.logins.level.read_only',
  operate: 'settings.logins.level.operate',
  administer: 'settings.logins.level.administer',
} as const satisfies Record<DataOf<'main', 'mcp.login_list'>['items'][number]['level'], string>;

export function ApproverRuleCard({
  settings,
  members,
}: {
  settings: SettingsData;
  members: readonly Member[];
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [chosen, setChosen] = useState<ApproverRule | null>(null);
  const current = chosen ?? settings.approver_rule;
  useHold('dirty', chosen !== null && chosen !== settings.approver_rule);
  const act = useAct('settings.approver_rule_set', {
    refresh: ['settings.get', 'member.list', 'standing.list'],
    onDone: () => setChosen(null),
  });
  const standing = useRead('standing.list', { limit: 1 }, { events: ['standing.*'] });
  const activeMembers = members.filter((member) => member.state === 'active');
  const whoApproves = activeMembers
    .filter((member) => member.approves !== 'nothing')
    .map((member) => member.name);

  return (
    <Card
      level={2}
      title={t('settings.approver.title')}
      anchor="approver-rule"
      actions={<Tag>{t('settings.approver.tag')}</Tag>}
      footer={
        <Row justify="spread" wrap gap={12}>
          <Text size="small" tone="dim">
            {standing.state === 'ready'
              ? t('settings.approver.standing_count', { count: standing.data.counts.active })
              : ''}
          </Text>
          <Row gap={12}>
            <Link href={go.to('Approvals')}>{t('settings.approver.links.approvals')}</Link>
            <Link href={go.to('StandingApprovals')}>{t('settings.approver.links.standing')}</Link>
          </Row>
        </Row>
      }
    >
      <Stack gap={12}>
        <Radios
          label={t('settings.approver.title')}
          value={current}
          onChange={(next) => setChosen(next)}
          anchor="approver-rule-radios"
          options={ruleKeys.map((value) => ({
            value,
            label: t(ruleWords[value].label),
            detail: t(ruleWords[value].about),
          }))}
        />
        {activeMembers.length === 1 ? (
          <Note state="plain" title={t('settings.approver.sole')} />
        ) : whoApproves.length === 0 ? null : (
          <Text size="small" tone="dim">
            {t('settings.approver.today', { names: format.list(whoApproves) })}
          </Text>
        )}
        <Row gap={8}>
          <ActButton
            act={act}
            input={{ approver_rule: current }}
            label={t('settings.approver.save')}
            kind="ink"
            anchor="approver-rule-save"
            disabled={current === settings.approver_rule}
            done={
              act.now.state === 'ok' && act.now.data.standing_approvals_paused > 0
                ? t('settings.approver.saved_paused', { count: act.now.data.standing_approvals_paused })
                : t('settings.approver.saved')
            }
          />
        </Row>
        <Col gap={6}>
          <Text size="small" tone="dim">
            {t('settings.approver.note.own')}
          </Text>
          <Text size="small" tone="dim">
            {t('settings.approver.note.agent')}
          </Text>
          <Text size="small" tone="dim">
            {t('settings.approver.note.here')}
          </Text>
        </Col>
      </Stack>
    </Card>
  );
}

export function RunningAloneCard({
  settings,
  members,
}: {
  settings: SettingsData;
  members: readonly Member[];
}) {
  const { t } = useWords();
  const go = useGo();
  const activeMembers = members.filter((member) => member.state === 'active');

  const currentBackup = settings.backup_person?.membership_id ?? '';
  const [backupChoice, setBackupChoice] = useState<string | null>(null);
  const selectedBackup = backupChoice ?? currentBackup;
  const backupAct = useAct('settings.backup_person_set', {
    refresh: ['settings.get'],
    onDone: () => setBackupChoice(null),
  });

  const [expiryTyped, setExpiryTyped] = useState<string | null>(null);
  const expiryValue = expiryTyped ?? String(settings.approval_expiry_days);
  const parsedExpiry = /^\d+$/.test(expiryValue.trim()) ? Number(expiryValue.trim()) : NaN;
  const expiryValid = Number.isInteger(parsedExpiry) && parsedExpiry >= 1 && parsedExpiry <= 14;
  const expiryAct = useAct('settings.approval_expiry_set', {
    refresh: ['settings.get'],
    onDone: () => setExpiryTyped(null),
  });
  useHold(
    'dirty',
    (backupChoice !== null && backupChoice !== currentBackup) ||
      (expiryTyped !== null && expiryTyped !== String(settings.approval_expiry_days)),
  );

  const backupOptions = [
    { value: '', label: t('settings.alone.backup.nobody') },
    ...activeMembers.map((member) => ({ value: member.membership_id, label: member.name })),
  ];

  return (
    <Card level={2} title={t('settings.alone.title')} anchor="backup-person">
      <Cols min={240}>
        <Stack gap={8}>
          <Field
            label={t('settings.alone.backup.label')}
            hint={
              activeMembers.length <= 1
                ? t('settings.alone.backup.only_one')
                : settings.backup_person === null
                  ? t('settings.alone.backup.none_hint')
                  : t('settings.alone.backup.hint')
            }
          >
            <Select
              label={t('settings.alone.backup.label')}
              closeLabel={t('answer.close')}
              value={selectedBackup}
              options={backupOptions}
              onChange={(next) => setBackupChoice(next)}
              anchor="backup-person-select"
            />
          </Field>
          <ActButton
            act={backupAct}
            input={{ membership_id: selectedBackup === '' ? null : selectedBackup }}
            label={t('settings.alone.backup.save')}
            size="small"
            anchor="backup-person-save"
            disabled={selectedBackup === currentBackup}
            done={t('settings.alone.backup.saved')}
          />
        </Stack>

        <Stack gap={8}>
          <Field
            label={t('settings.alone.expiry.label')}
            hint={t('settings.alone.expiry.hint')}
            error={!expiryValid ? t('settings.alone.expiry.invalid') : undefined}
          >
            <Input
              value={expiryValue}
              onChange={(value) => setExpiryTyped(value)}
              anchor="approval-expiry-input"
              maxLength={4}
            />
          </Field>
          <ActButton
            act={expiryAct}
            input={{ approval_expiry_days: expiryValid ? parsedExpiry : settings.approval_expiry_days }}
            label={t('settings.alone.expiry.save')}
            size="small"
            anchor="approval-expiry-save"
            disabled={!expiryValid || parsedExpiry === settings.approval_expiry_days}
            done={t('settings.alone.expiry.saved')}
          />
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('settings.alone.default_wait.label')}
          </Text>
          <Row justify="spread" wrap gap={8}>
            <Text face="mono" weight={600}>
              {settings.default_wait_hours === 0
                ? t('settings.alone.default_wait.immediate')
                : t('settings.alone.default_wait.hours', { count: settings.default_wait_hours })}
            </Text>
            <Button label={t('settings.alone.default_wait.link')} size="small" {...go.way('Control')} />
          </Row>
          <Text size="small" tone="faint">
            {t('settings.alone.default_wait.hint')}
          </Text>
        </Stack>
      </Cols>
      <ActAnswer act={backupAct} label={t('settings.alone.backup.save')} />
      <ActAnswer act={expiryAct} label={t('settings.alone.expiry.save')} />
    </Card>
  );
}

export function AgentLoginsCard() {
  const { t, format } = useWords();
  const go = useGo();
  const logins = useReadPages('mcp.login_list', { state: 'active', limit: 200 }, { events: ['login.*'] });
  const loginsAll = useEveryPage(logins);
  return (
    <Card
      level={2}
      title={t('settings.logins.title')}
      anchor="agent-logins-summary"
      actions={
        <Button label={t('settings.logins.all')} size="small" kind="ghost" {...go.way('AgentLogins')} />
      }
    >
      <ListReading read={logins} empty={<Text tone="dim">{t('settings.logins.none')}</Text>}>
        {(items) => (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {loginsAll
                ? t('settings.logins.active', { count: items.length })
                : t('settings.logins.loading')}
            </Text>
            {items.slice(0, 3).map((login, index) => (
              <Row key={login.id} justify="spread" wrap gap={8}>
                <Col gap={2}>
                  <Text size="small" weight={600}>
                    {items.filter((other) => other.client.name === login.client.name).length > 1
                      ? `${login.client.name} #${index + 1}`
                      : login.client.name}
                  </Text>
                  <Text size="tiny" tone="dim">
                    {`${t('settings.logins.detail', {
                      name: login.person.name,
                      level: t(loginLevelWords[login.level]),
                    })} · ${format.day(login.approved_at)}`}
                  </Text>
                </Col>
                <Chip state="sea">{t(loginLevelWords[login.level])}</Chip>
              </Row>
            ))}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}
