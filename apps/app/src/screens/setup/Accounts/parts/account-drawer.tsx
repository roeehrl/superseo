/** Account detail drawer: update, sign in, standing check/report, pause/resume/remove, D62 code source. */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { ActorName } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Select,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type AccountFull,
  accountRefresh,
  codeSourceOptions,
  codeSourceWords,
  defaultOriginForNetwork,
  handoffReasonWords,
  type RunnerRow,
  runsOnOptions,
  runsOnWords,
  seenOptions,
  seenWords,
  sessionColor,
  standingColor,
} from './shared.ts';

const { useRead, useReadPages, useAct, useForm, useGo, useParams } = screenHooks('Accounts');

export function useAccountRemoval() {
  const { t } = useWords();
  const [, setParams] = useParams();
  const act = useAct('account.remove', {
    refresh: accountRefresh,
    onDone: () => setParams({ account: null }),
  });
  return { act, done: t('accounts.account.removed') };
}
export type AccountRemoval = ReturnType<typeof useAccountRemoval>;

const orgOwnerValue = '__org__';

function UpdateForm({ detail }: { detail: AccountFull }) {
  const { t } = useWords();
  const { words } = useEngine();
  const members = useReadPages(
    'member.list',
    { include_removed: false, limit: 100 },
    { events: [], idOf: (row) => row.membership_id },
  );
  useEveryPage(members);
  const source = {
    label: detail.label,
    note: detail.note,
    owner_id: detail.owner_id,
    runs_on: detail.runs_on,
  };
  const form = useForm('account.update', {
    initial: { account_id: detail.id, ...source },
    source,
    refresh: accountRefresh,
  });
  const label = form.field('label');
  const note = form.field('note');
  const ownerId = form.field('owner_id');
  const runsOn = form.field('runs_on');
  const ownerValue = ownerId.value ?? null;
  const ownerOptions = [
    { value: orgOwnerValue, label: t('accounts.accounts.owner_org') },
    ...members.items.map((member) => ({ value: member.membership_id, label: member.name })),
    ...(ownerValue !== null && !members.items.some((m) => m.membership_id === ownerValue)
      ? [{ value: ownerValue, label: detail.owner?.name ?? ownerValue }]
      : []),
  ];
  return (
    <Card title={t('accounts.account.facts')} level={3}>
      <Col gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            label: t('accounts.account.label'),
            note: t('accounts.account.note'),
            owner_id: t('accounts.account.owner'),
            runs_on: t('accounts.account.runs_on'),
          }}
        />
        <Field label={t('accounts.account.label')} error={label.error}>
          <Input value={label.value ?? ''} onChange={label.onChange} anchor="account-label" />
        </Field>
        <Field label={t('accounts.account.runs_on')} error={runsOn.error}>
          <Select
            options={runsOnOptions.map((value) => ({ value, label: t(runsOnWords[value]) }))}
            value={runsOn.value ?? detail.runs_on}
            onChange={runsOn.onChange}
            closeLabel={words('answer.close')}
            anchor="account-runs-on"
          />
        </Field>
        <Field
          label={t('accounts.account.owner')}
          hint={t('accounts.account.owner_hint')}
          error={ownerId.error}
        >
          <Select
            options={ownerOptions}
            value={ownerId.value ?? orgOwnerValue}
            onChange={(next) => ownerId.onChange(next === orgOwnerValue ? null : next)}
            closeLabel={words('answer.close')}
            anchor="account-owner"
          />
        </Field>
        <Field label={t('accounts.account.note')} error={note.error}>
          <Input value={note.value ?? ''} onChange={note.onChange} anchor="account-note" />
        </Field>
        <ActButton
          form={form}
          label={t('accounts.account.save')}
          done={t('accounts.account.saved')}
          kind="ink"
          anchor="account-save"
          disabled={!form.isDirty}
        />
      </Col>
    </Card>
  );
}

function CodeSourceCard({
  detail,
  hasTotpSeed,
  hasMailbox,
  hasCodeSender,
}: {
  detail: AccountFull;
  hasTotpSeed: boolean;
  hasMailbox: boolean;
  hasCodeSender: boolean;
}) {
  const { t, format } = useWords();
  const [choice, setChoice] = useState<AccountFull['code_source']>(detail.code_source);
  const act = useAct('account.code_source_set', {
    refresh: accountRefresh,
  });
  useHold('dirty', choice !== detail.code_source);
  const missingOf = (value: AccountFull['code_source']): string | null => {
    if ((value === 'authenticator' || value === 'both') && !hasTotpSeed)
      return t('accounts.account.code_source_authenticator_missing');
    if ((value === 'mailbox_rule' || value === 'both') && !hasMailbox)
      return t('accounts.account.code_source_mailbox_missing');
    if ((value === 'mailbox_rule' || value === 'both') && !hasCodeSender)
      return t('accounts.account.code_source_sender_missing');
    return null;
  };
  const selectedMissing = missingOf(choice);
  const { codes_28_days: codes } = detail;
  return (
    <Card title={t('accounts.account.code_source_title')} level={3}>
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('accounts.account.code_source_about')}
        </Text>
        <Row wrap gap={8}>
          {codeSourceOptions.map((value) => {
            const missing = missingOf(value);
            return (
              <Col key={value} gap={4}>
                <Button
                  label={t(codeSourceWords[value])}
                  size="small"
                  kind={choice === value ? 'ink' : 'plain'}
                  disabled={missing !== null}
                  reason={missing ?? undefined}
                  anchor={`code-source-${value}`}
                  onPress={() => setChoice(value)}
                />
              </Col>
            );
          })}
        </Row>
        {choice === 'none' ? null : (
          <Text size="tiny" tone="faint">
            {choice === 'authenticator' || choice === 'both'
              ? t('accounts.account.code_source_auth_help')
              : t('accounts.account.code_source_mail_help')}
          </Text>
        )}
        <ActButton
          act={act}
          input={{ account_id: detail.id, code_source: choice }}
          label={t('accounts.account.code_source_save')}
          done={t('accounts.account.code_source_saved')}
          kind="danger"
          anchor="code-source-save"
          disabled={selectedMissing !== null || choice === detail.code_source}
          reason={selectedMissing ?? undefined}
        />
        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('accounts.account.codes_28d')}
          </Text>
          {codes.from_authenticator === 0 && codes.from_mailbox === 0 && codes.handoffs.length === 0 ? (
            <Text size="small" tone="faint">
              {t('accounts.account.codes_none')}
            </Text>
          ) : (
            <Row wrap gap={8}>
              <Chip state="sea">{t('accounts.account.codes_auth', { count: codes.from_authenticator })}</Chip>
              <Chip state="sea">{t('accounts.account.codes_mail', { count: codes.from_mailbox })}</Chip>
              {codes.handoffs.map(({ reason, count }) => (
                <Chip key={reason} state="magenta">
                  {`${t(handoffReasonWords[reason])}: ${format.number(count)}`}
                </Chip>
              ))}
            </Row>
          )}
        </Col>
      </Col>
    </Card>
  );
}

function ReportCard({ detail }: { detail: AccountFull }) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('account.standing_report', {
    initial: { account_id: detail.id, saw: 'warning' as const, note: '' },
    refresh: accountRefresh,
  });
  const saw = form.field('saw');
  const note = form.field('note');
  return (
    <Card title={t('accounts.account.report_title')} level={3}>
      <Col gap={12}>
        <Field label={t('accounts.account.report_saw')} error={saw.error}>
          <Select
            options={seenOptions.map((value) => ({ value, label: t(seenWords[value]) }))}
            value={saw.value ?? 'warning'}
            onChange={saw.onChange}
            closeLabel={words('answer.close')}
            anchor="report-saw"
          />
        </Field>
        <Field label={t('accounts.account.report_note')} error={note.error}>
          <Input
            value={note.value ?? ''}
            onChange={(next) => note.onChange(next.trim() === '' ? undefined : next)}
            anchor="report-note"
          />
        </Field>
        <ActButton
          form={form}
          label={t('accounts.account.report_submit')}
          done={t('accounts.account.report_done')}
          anchor="report-submit"
        />
      </Col>
    </Card>
  );
}

function SignInCard({ detail, runners }: { detail: AccountFull; runners: readonly RunnerRow[] }) {
  const { t } = useWords();
  const go = useGo();
  const open = useAct('browser.session_open', { refresh: accountRefresh });
  const activeRunners = runners.filter(({ health }) => health === 'online' || health === 'off');
  const opened = open.now.state === 'ok' ? open.now.data : null;
  const isApiRouted =
    detail.connection_id !== null || ['github', 'linkedin', 'x', 'youtube'].includes(detail.place.network);
  return (
    <Card title={t('accounts.account.sign_in_title')} level={3}>
      <Col gap={12}>
        {isApiRouted ? <Note state="fair" title={t('accounts.accounts.api_connected_note')} /> : null}
        <Row wrap gap={8}>
          <ActButton
            act={open}
            input={{ account_id: detail.id, sign_in_at: { place: 'cloud' } }}
            label={t('accounts.account.sign_in_cloud')}
            done={t('accounts.account.sign_in_opened')}
            elsewhere
            anchor="sign-in-cloud"
          />
          {activeRunners.map((runner) => (
            <ActButton
              key={runner.id}
              act={open}
              input={{ account_id: detail.id, sign_in_at: { place: 'runner', runner_id: runner.id } }}
              label={t('accounts.account.sign_in_runner', { name: runner.label })}
              done={t('accounts.account.sign_in_opened')}
              elsewhere
              anchor={`sign-in-runner-${runner.id}`}
            />
          ))}
        </Row>
        {activeRunners.length === 0 ? (
          <Text size="small" tone="faint">
            {t('accounts.account.no_runners')}
          </Text>
        ) : null}
        <ActAnswer
          act={open}
          label={t('accounts.account.sign_in_title')}
          done={t('accounts.account.sign_in_opened')}
        />
        {opened === null ? null : (
          <Link href={go.to('BrowserSession', { session: opened.id })}>
            {t('accounts.account.open_session')}
          </Link>
        )}
      </Col>
    </Card>
  );
}

function UnattendedCard({
  detail,
  hasPassword,
  hasGoogleSso,
  hasTotpSeed,
  onStoreSecret,
}: {
  detail: AccountFull;
  hasPassword: boolean;
  hasGoogleSso: boolean;
  hasTotpSeed: boolean;
  onStoreSecret: (accountId: string, kind: 'password' | 'totp_seed', method?: 'site' | 'google_sso') => void;
}) {
  const { t } = useWords();
  if (detail.runs_on === 'runner_only') return null;
  const codeSourceReady = detail.code_source === 'authenticator' || detail.code_source === 'both';
  const isNativeGoogle = defaultOriginForNetwork(detail.place.network) === 'https://accounts.google.com';
  const steps = [
    {
      key: 'password',
      label: t(
        hasGoogleSso
          ? 'accounts.account.unattended.step_password_google'
          : 'accounts.account.unattended.step_password',
      ),
      done: hasPassword,
    },
    { key: 'totp', label: t('accounts.account.unattended.step_totp'), done: hasTotpSeed },
    { key: 'source', label: t('accounts.account.unattended.step_code_source'), done: codeSourceReady },
  ] as const;
  return (
    <Card title={t('accounts.account.unattended.title')} level={3}>
      <Col gap={12}>
        <Note state="watch">
          <Text size="small">{t('accounts.account.unattended.about')}</Text>
        </Note>
        <List label={t('accounts.account.unattended.title')}>
          {steps.map((step, index) => (
            <ListRow
              key={step.key}
              title={step.label}
              last={index === steps.length - 1}
              trail={
                <Chip state={step.done ? 'fair' : 'watch'}>
                  {t(
                    step.done
                      ? 'accounts.account.unattended.status_ready'
                      : 'accounts.account.unattended.status_missing',
                  )}
                </Chip>
              }
            />
          ))}
        </List>
        <Row wrap gap={8}>
          {isNativeGoogle ? null : (
            <Button
              label={t('accounts.account.unattended.store_google_sso')}
              size="small"
              icon="lock"
              anchor="account-store-google-sso"
              onPress={() => onStoreSecret(detail.id, 'password', 'google_sso')}
            />
          )}
          <Button
            label={t('accounts.account.unattended.store_password')}
            size="small"
            icon="lock"
            anchor="account-store-password"
            onPress={() => onStoreSecret(detail.id, 'password', 'site')}
          />
          <Button
            label={t('accounts.account.unattended.store_totp')}
            size="small"
            icon="lock"
            kind={hasTotpSeed ? 'plain' : 'ink'}
            anchor="account-store-totp"
            onPress={() => onStoreSecret(detail.id, 'totp_seed', hasGoogleSso ? 'google_sso' : 'site')}
          />
        </Row>
      </Col>
    </Card>
  );
}

function OpenedAccount({
  detail,
  runners,
  hasPassword,
  hasGoogleSso,
  hasTotpSeed,
  removal,
  onStoreSecret,
}: {
  detail: AccountFull;
  runners: readonly RunnerRow[];
  hasPassword: boolean;
  hasGoogleSso: boolean;
  hasTotpSeed: boolean;
  removal: AccountRemoval;
  onStoreSecret: (accountId: string, kind: 'password' | 'totp_seed', method?: 'site' | 'google_sso') => void;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const check = useAct('account.standing_check', { refresh: accountRefresh });
  const pause = useAct('account.pause', { refresh: accountRefresh });
  const resume = useAct('account.resume', { refresh: accountRefresh });
  const hasMailbox = detail.has_mailbox;
  const hasCodeSender = detail.has_code_sender;
  const input = { account_id: detail.id };
  return (
    <Stack gap={16}>
      <Row wrap gap={8}>
        <ActButton
          act={check}
          input={input}
          label={t('accounts.account.standing_check')}
          done={t('accounts.account.standing_checked')}
          icon="refresh"
          elsewhere
          anchor="account-standing-check"
        />
        {detail.paused === null ? (
          <ActButton
            act={pause}
            input={input}
            label={t('accounts.account.pause')}
            elsewhere
            anchor="account-pause"
          />
        ) : (
          <ActButton
            act={resume}
            input={input}
            label={t('accounts.account.resume')}
            kind="danger"
            elsewhere
            anchor="account-resume"
          />
        )}
        <ActButton
          act={removal.act}
          input={input}
          label={t('accounts.account.remove')}
          kind="danger"
          elsewhere
          anchor="account-remove"
        />
      </Row>
      <ActAnswer
        act={check}
        label={t('accounts.account.standing_check')}
        done={t('accounts.account.standing_checked')}
      />
      <ActAnswer act={pause} label={t('accounts.account.pause')} done={t('accounts.account.paused')} />
      <ActAnswer act={resume} label={t('accounts.account.resume')} done={t('accounts.account.resumed')} />
      <Facts
        items={[
          {
            key: 'standing',
            term: t('accounts.accounts.col.standing'),
            value: (
              <Chip state={standingColor[detail.standing]}>
                {stateWord(locale, 'accounts', detail.standing)}
              </Chip>
            ),
          },
          {
            key: 'owner',
            term: t('accounts.accounts.col.owner'),
            value:
              detail.owner === null ? (
                <Text size="small">{t('accounts.accounts.owner_org')}</Text>
              ) : (
                <ActorName actor={detail.owner} />
              ),
          },
          {
            key: 'place',
            term: t('accounts.accounts.col.account'),
            value: detail.place.name,
          },
          {
            key: 'codes',
            term: t('accounts.accounts.col.codes'),
            value: t(codeSourceWords[detail.code_source]),
          },
        ]}
      />
      {detail.standing_reason === null ? null : <Note title={detail.standing_reason} />}
      <UnattendedCard
        detail={detail}
        hasPassword={hasPassword}
        hasGoogleSso={hasGoogleSso}
        hasTotpSeed={hasTotpSeed}
        onStoreSecret={onStoreSecret}
      />
      <SignInCard detail={detail} runners={runners} />
      <CodeSourceCard
        detail={detail}
        hasTotpSeed={hasTotpSeed}
        hasMailbox={hasMailbox}
        hasCodeSender={hasCodeSender}
      />
      <UpdateForm detail={detail} />
      <ReportCard detail={detail} />
      <Card title={t('accounts.account.sessions')} level={3} body="flush">
        {detail.sessions.length === 0 ? (
          <Empty icon="eye">{t('accounts.account.sessions_empty')}</Empty>
        ) : (
          <List label={t('accounts.account.sessions')}>
            {detail.sessions.map((session, index) => (
              <ListRow
                key={session.id}
                title={session.goal}
                href={go.to('BrowserSession', { session: session.id })}
                last={index === detail.sessions.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {format.dateTime(session.queued_at)}
                  </Text>
                }
                trail={
                  <Chip state={sessionColor[session.state]}>
                    {stateWord(locale, 'browser_sessions', session.state)}
                  </Chip>
                }
              />
            ))}
          </List>
        )}
      </Card>
      <Card title={t('accounts.account.history')} level={3} body="flush">
        {detail.history.length === 0 ? (
          <Empty icon="list">{t('accounts.account.history_empty')}</Empty>
        ) : (
          <List label={t('accounts.account.history')}>
            {detail.history.map((entry, index) => (
              <ListRow
                key={`${entry.at}-${entry.what}-${index}`}
                title={entry.what}
                last={index === detail.history.length - 1}
                meta={
                  <Text size="small" tone="dim">
                    {[format.dateTime(entry.at), entry.by?.name ?? null, entry.reported?.note ?? null]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </Text>
                }
              />
            ))}
          </List>
        )}
      </Card>
    </Stack>
  );
}

export function AccountDrawer({
  id,
  runners,
  removal,
  onStoreSecret,
  onClose,
}: {
  id: string;
  runners: readonly RunnerRow[];
  removal: AccountRemoval;
  onStoreSecret: (accountId: string, kind: 'password' | 'totp_seed', method?: 'site' | 'google_sso') => void;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const read = useRead(
    'account.get',
    { account_id: id },
    { events: ['session.*', 'handoff.*', 'browser.code_entered'] },
  );
  // Account-scoped lookup checks both password and TOTP entries without org-wide pagination truncation.
  const vaultRead = useRead('browser.vault_list', { account_id: id, limit: 20 }, { events: [] });
  const hasPassword =
    vaultRead.state === 'ready' &&
    vaultRead.data.items.some((entry) => entry.account_id === id && entry.kind === 'password');
  const hasGoogleSso =
    vaultRead.state === 'ready' &&
    vaultRead.data.items.some(
      (entry) =>
        entry.account_id === id &&
        entry.kind === 'password' &&
        entry.origin === 'https://accounts.google.com',
    );
  const hasTotpSeed =
    vaultRead.state === 'ready' &&
    vaultRead.data.items.some((entry) => entry.account_id === id && entry.kind === 'totp_seed');
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      width="wide"
      title={read.state === 'ready' ? read.data.handle : t('screen.Accounts')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="account-drawer"
    >
      {isGone ? (
        <Text>{t('accounts.account.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(detail) => (
            <OpenedAccount
              detail={detail}
              runners={runners}
              hasPassword={hasPassword}
              hasGoogleSso={hasGoogleSso}
              hasTotpSeed={hasTotpSeed}
              removal={removal}
              onStoreSecret={onStoreSecret}
            />
          )}
        </Reading>
      )}
    </Drawer>
  );
}
