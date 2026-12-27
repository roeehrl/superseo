/** Accounts: `/accounts`. Chapter 18b section 3.2. */
import { ActAnswer, ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Col, MainAside, PageHead, SectionHead, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { AccountDrawer, useAccountRemoval } from './parts/account-drawer.tsx';
import { AccountFigures, AccountsTable, AddAccountModal } from './parts/accounts-table.tsx';
import { CodesCard, RulesCard } from './parts/codes.tsx';
import { ProfilesCard } from './parts/profiles.tsx';
import { EnrollRunnerModal, RunnerDrawer, RunnersCard, useRunnerRevoke } from './parts/runners.tsx';
import { RecordingsCard, SessionsCard } from './parts/sessions.tsx';
import { VaultCard, VaultModal } from './parts/vault.tsx';

const { useRead, useReadPages, useParams } = screenHooks('Accounts');

function useHeadline(accountsCount: number | null, waitingCount: number, codesEntered: number): string {
  const { t, format } = useWords();
  if (accountsCount === null) return t('screen.Accounts');
  if (accountsCount === 0) return t('accounts.title.none');
  if (codesEntered === 1 && waitingCount > 0) {
    return t('accounts.title.codes_and_waiting_one', { count: waitingCount });
  }
  if (codesEntered > 1 && waitingCount > 0) {
    return t('accounts.title.codes_and_waiting', {
      codes: format.number(codesEntered),
      count: waitingCount,
    });
  }
  if (waitingCount > 0) return t('accounts.title.waiting', { count: waitingCount });
  if (codesEntered > 0) return t('accounts.title.codes_only', { count: codesEntered });
  return t('accounts.title.steady', { count: accountsCount });
}

function Accounts() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const [addingAccount, setAddingAccount] = useState(false);
  const [enrollingRunner, setEnrollingRunner] = useState(false);
  const [addingSecret, setAddingSecret] = useState(false);

  const accounts = useReadPages(
    'account.list',
    { limit: 200, with_removed: false },
    { events: ['session.*', 'browser.code_entered'] },
  );
  const sessionFilter = params.sessions ?? undefined;
  const sessions = useReadPages(
    'browser.session_list',
    { limit: 50, ...(sessionFilter === undefined ? {} : { sessions: sessionFilter }) },
    { events: ['session.*', 'handoff.*', 'browser.code_entered'] },
  );
  // Independent unfiltered needs_you query so KPI/headline never drop to 0 when the table filter changes.
  const waitingSessions = useReadPages(
    'browser.session_list',
    { limit: 50, sessions: 'needs_you' },
    { events: ['session.*', 'handoff.*'] },
  );
  const recordings = useReadPages(
    'browser.recording_list',
    { limit: 50 },
    { events: ['session.*', 'handoff.*'] },
  );
  const profiles = useReadPages(
    'browser.profile_list',
    { limit: 100 },
    { events: ['session.*', 'browser.code_entered'] },
  );
  const vault = useReadPages('browser.vault_list', { limit: 100 }, { events: [] });
  const runners = useReadPages('runner.list', { limit: 50 }, { events: [] });
  const settings = useRead('settings.get', {}, { events: [] });
  const codeEvents = useRead(
    'event.list',
    { after: 0, limit: 200, names: ['browser.code_entered'] },
    { events: ['browser.code_entered'] },
  );

  const accountRemoval = useAccountRemoval();
  const runnerRevoke = useRunnerRevoke();

  const allAccounts = useEveryPage(accounts);
  const allWaiting = useEveryPage(waitingSessions);
  const allRunners = useEveryPage(runners);
  const codesEntered =
    codeEvents.state === 'ready' && !codeEvents.data.missed ? codeEvents.data.events.length : null;
  const waitingCount = allWaiting
    ? waitingSessions.items.filter(({ state }) => state === 'handoff').length
    : 0;
  const onlineRunners = allRunners ? runners.items.filter(({ health }) => health === 'online').length : 0;
  const signInFromVault = settings.state === 'ready' ? settings.data.signin_from_vault : null;

  const title = useHeadline(allAccounts ? accounts.items.length : null, waitingCount, codesEntered ?? 0);
  const eyebrow = allAccounts
    ? [
        t('accounts.eyebrow.accounts', { count: accounts.items.length }),
        ...(allRunners
          ? [
              onlineRunners > 0
                ? t('accounts.eyebrow.runners', { count: onlineRunners })
                : t('accounts.eyebrow.runners_none'),
            ]
          : []),
        ...(signInFromVault === null
          ? []
          : [t(signInFromVault ? 'accounts.eyebrow.signin_on' : 'accounts.eyebrow.signin_off')]),
      ].join(' · ')
    : undefined;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={t('accounts.sub')}
        actions={
          <Button
            label={t('accounts.add_account')}
            kind="ink"
            icon="plus"
            anchor="add-account"
            onPress={() => setAddingAccount(true)}
          />
        }
      />
      <ActAnswer act={accountRemoval.act} label={t('accounts.account.remove')} done={accountRemoval.done} />
      <ActAnswer act={runnerRevoke.act} label={t('accounts.runners.revoke')} done={runnerRevoke.done} />
      <AccountFigures
        accounts={accounts.items}
        waitingCount={waitingCount}
        runners={runners.items}
        codesEntered={codesEntered}
        loading={!allAccounts || !allWaiting || !allRunners}
      />
      <Col gap={12}>
        <SectionHead
          index="01"
          title={t('accounts.section.accounts')}
          actions={
            <Text size="small" tone="faint">
              {t('accounts.section.accounts_about')}
            </Text>
          }
        />
        <ListReading read={accounts} empty={null}>
          {(items) => <AccountsTable accounts={items} onAdd={() => setAddingAccount(true)} />}
        </ListReading>
      </Col>
      <Col gap={12}>
        <SectionHead
          index="02"
          title={t('accounts.section.browser')}
          actions={
            <Text size="small" tone="faint">
              {t('accounts.section.browser_about')}
            </Text>
          }
        />
        <SessionsCard sessions={sessions} filter={params.sessions ?? 'all'} />
        <RecordingsCard recordings={recordings} />
        <MainAside
          width="wide"
          aside={
            <Stack gap={16}>
              <RunnersCard runners={runners} onEnroll={() => setEnrollingRunner(true)} />
              <VaultCard
                vault={vault}
                signInFromVault={signInFromVault}
                onAdd={() => setAddingSecret(true)}
              />
              <RulesCard />
            </Stack>
          }
        >
          <ProfilesCard profiles={profiles} hasRunners={runners.items.length > 0} />
        </MainAside>
      </Col>
      <Col gap={12}>
        <SectionHead
          index="03"
          title={t('accounts.section.codes')}
          actions={
            <Text size="small" tone="faint">
              {t('accounts.section.codes_about')}
            </Text>
          }
        />
        <CodesCard accounts={accounts.items} events={codeEvents} />
      </Col>
      {addingAccount ? <AddAccountModal onClose={() => setAddingAccount(false)} /> : null}
      {enrollingRunner ? <EnrollRunnerModal onClose={() => setEnrollingRunner(false)} /> : null}
      {addingSecret ? (
        <VaultModal
          accounts={accounts.items}
          runners={runners.items}
          onClose={() => setAddingSecret(false)}
        />
      ) : null}
      {params.account === null ? null : (
        <AccountDrawer
          key={params.account}
          id={params.account}
          runners={runners.items}
          removal={accountRemoval}
          onClose={() => setParams({ account: null })}
        />
      )}
      {params.runner === null ? null : (
        <RunnerDrawer
          key={params.runner}
          id={params.runner}
          revoke={runnerRevoke}
          onClose={() => setParams({ runner: null })}
        />
      )}
    </Stack>
  );
}

export default defineScreen('Accounts', {
  Component: Accounts,
  title: (t) => t('screen.Accounts'),
});
