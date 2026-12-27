/** Settings: `/settings`. Chapter 18b section 3.4. */
import { Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, MainAside, PageHead, SectionHead, Stack } from '@superseo/ui';
import { useState } from 'react';
import { AccountSection } from './parts/account.tsx';
import { BillingSection } from './parts/billing.tsx';
import { OrganizationSection } from './parts/organization.tsx';
import { PeopleSection, RoleMatrixCard } from './parts/people.tsx';
import { AgentLoginsCard, ApproverRuleCard, RunningAloneCard } from './parts/rules.tsx';
import { VisibilitySection } from './parts/visibility.tsx';

const { useRead, useReadPages, useGo } = screenHooks('Settings');

function Settings() {
  const { t } = useWords();
  const go = useGo();
  const [includeRemoved, setIncludeRemoved] = useState(false);

  const org = useRead('org.get', {}, { events: [] });
  const settings = useRead('settings.get', {}, { events: [] });
  const membersRead = useReadPages(
    'member.list',
    { include_removed: false, limit: 100 },
    { events: [], idOf: (row) => row.membership_id },
  );
  const membersAll = useEveryPage(membersRead);
  const loginsRead = useReadPages('mcp.login_list', { state: 'active', limit: 200 }, { events: ['login.*'] });
  const loginsAll = useEveryPage(loginsRead);

  const activeCount = membersRead.items.filter((member) => member.state === 'active').length;
  const orgName = org.state === 'ready' ? org.data.name : undefined;

  const title =
    membersAll && settings.state === 'ready'
      ? `${t('settings.title.summary', { count: activeCount })} ${t(
          settings.data.approver_rule === 'any_member'
            ? 'settings.title.rule.any_member'
            : settings.data.approver_rule === 'admins'
              ? 'settings.title.rule.admins'
              : 'settings.title.rule.account_owner',
        )}`
      : t('settings.title.default');

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={orgName === undefined ? undefined : t('settings.eyebrow.org', { name: orgName })}
        title={title}
        sub={t('settings.sub')}
        actions={
          <>
            <Button label={t('settings.link.access_log')} icon="history" {...go.way('AccessLog')} />
            <Button label={t('settings.link.operations')} icon="list" {...go.way('Operations')} />
          </>
        }
      />

      <SectionHead index="01" title={t('settings.section.people')} />
      <PeopleSection
        loginsCount={loginsAll ? loginsRead.items.length : null}
        includeRemoved={includeRemoved}
        onIncludeRemoved={setIncludeRemoved}
      />

      <Reading read={settings}>
        {(settingsData) => (
          <Stack gap={24}>
            <MainAside
              width="wide"
              aside={
                <Stack gap={16}>
                  <ApproverRuleCard settings={settingsData} members={membersRead.items} />
                  <AgentLoginsCard />
                </Stack>
              }
            >
              <RoleMatrixCard />
            </MainAside>

            <SectionHead index="02" title={t('settings.section.visibility')} />
            <VisibilitySection settings={settingsData} />

            <SectionHead index="03" title={t('settings.section.organization')} />
            <RunningAloneCard settings={settingsData} members={membersRead.items} />
            <Reading read={org}>
              {(orgData) => <OrganizationSection org={orgData} settings={settingsData} />}
            </Reading>
          </Stack>
        )}
      </Reading>

      <SectionHead index="04" title={t('settings.section.billing')} />
      <BillingSection />

      <SectionHead index="05" title={t('settings.section.account')} />
      <AccountSection />
    </Stack>
  );
}

export default defineScreen('Settings', {
  Component: Settings,
  title: (t) => t('screen.Settings'),
});
