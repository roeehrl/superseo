/** Settings: `/settings`. Chapter 18b section 3.4. */
import { Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { usePreferences } from '@superseo/screens/session';
import { Button, MainAside, Note, PageHead, Row, SectionHead, Stack, useAnchorRegistry } from '@superseo/ui';
import { useEffect, useRef, useState } from 'react';
import { AccountSection } from './parts/account.tsx';
import { BillingSection } from './parts/billing.tsx';
import { OrganizationSection } from './parts/organization.tsx';
import { PeopleSection, RoleMatrixCard } from './parts/people.tsx';
import { AgentLoginsCard, ApproverRuleCard, RunningAloneCard } from './parts/rules.tsx';
import { VisibilitySection } from './parts/visibility.tsx';

const { useRead, useReadPages, useGo, useParams } = screenHooks('Settings');

const knownSections = ['people', 'visibility', 'organization', 'billing', 'account'] as const;
type KnownSection = (typeof knownSections)[number];

const isKnownSection = (value: string): value is KnownSection =>
  (knownSections as readonly string[]).includes(value);

function Settings() {
  const { t } = useWords();
  const go = useGo();
  const [params] = useParams();
  const anchors = useAnchorRegistry();
  const { mode } = usePreferences();
  const [includeRemoved, setIncludeRemoved] = useState(false);

  const org = useRead('org.get', {}, { events: ['org.*', 'pause.*'] });
  const settings = useRead('settings.get', {}, { events: ['settings.*'] });
  const membersRead = useReadPages(
    'member.list',
    { include_removed: false, limit: 100 },
    { events: ['member.*'], idOf: (row) => row.membership_id },
  );
  const membersAll = useEveryPage(membersRead);
  const loginsRead = useReadPages('mcp.login_list', { state: 'active', limit: 200 }, { events: ['login.*'] });
  const loginsAll = useEveryPage(loginsRead);

  const sectionParam = params.section;
  const unknownSection = sectionParam !== null && !isKnownSection(sectionParam) ? sectionParam : null;
  const scrolledRef = useRef<string | null>(null);

  useEffect(() => {
    if (sectionParam === null || !isKnownSection(sectionParam)) {
      scrolledRef.current = null;
      return;
    }
    if (scrolledRef.current === sectionParam) return;
    if ((sectionParam === 'visibility' || sectionParam === 'organization') && settings.state !== 'ready') {
      return;
    }
    if (sectionParam === 'organization' && org.state !== 'ready') return;
    const targetId = `section-${sectionParam}`;
    const found = anchors?.byTestId(targetId);
    const element =
      typeof document !== 'undefined' ? document.querySelector(`[data-testid="${targetId}"]`) : null;
    if (found === undefined && element === null) return;
    scrolledRef.current = sectionParam;
    if (element !== null && 'scrollIntoView' in element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'start' });
    }
    found?.focus();
  }, [sectionParam, settings.state, org.state, anchors]);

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
          <Button
            label={t('settings.people.invite.send')}
            kind="ink"
            icon="plus"
            onPress={() => {
              anchors?.byTestId('invite-email')?.focus();
            }}
          />
        }
      />

      {unknownSection === null ? null : (
        <Note
          state="watch"
          anchor="unknown-section"
          title={t('settings.section.unknown', { section: unknownSection })}
        />
      )}

      <Stack gap={16} anchor="section-people">
        <SectionHead index="01" title={t('settings.section.people')} />
        <PeopleSection
          loginsCount={loginsAll ? loginsRead.items.length : null}
          includeRemoved={includeRemoved}
          onIncludeRemoved={setIncludeRemoved}
        />
      </Stack>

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

            <Stack gap={16} anchor="section-visibility">
              <SectionHead index="02" title={t('settings.section.visibility')} />
              <VisibilitySection settings={settingsData} />
            </Stack>

            <Stack gap={16} anchor="section-organization">
              <SectionHead index="03" title={t('settings.section.organization')} />
              <RunningAloneCard settings={settingsData} members={membersRead.items} />
              <Reading read={org}>
                {(orgData) => <OrganizationSection org={orgData} settings={settingsData} />}
              </Reading>
            </Stack>
          </Stack>
        )}
      </Reading>

      <Stack gap={16} anchor="section-billing">
        <SectionHead index="04" title={t('settings.section.billing')} />
        <BillingSection />
      </Stack>

      <Stack gap={16} anchor="section-account">
        <SectionHead index="05" title={t('settings.section.account')} />
        <AccountSection />
      </Stack>

      <Row wrap gap={8}>
        <Button
          label={t('settings.link.notifications')}
          kind="ghost"
          size="small"
          icon="bell"
          {...go.way('Notifications')}
        />
        <Button
          label={t('settings.link.accounts')}
          kind="ghost"
          size="small"
          icon="key"
          {...go.way('Accounts')}
        />
        {mode === 'power' ? (
          <Button
            label={t('settings.link.data')}
            kind="ghost"
            size="small"
            icon="server"
            {...go.way('Data')}
          />
        ) : null}
        <Button
          label={t('settings.link.access_log')}
          kind="ghost"
          size="small"
          icon="history"
          {...go.way('AccessLog')}
        />
        <Button
          label={t('settings.link.operations')}
          kind="ghost"
          size="small"
          icon="list"
          {...go.way('Operations')}
        />
      </Row>
    </Stack>
  );
}

export default defineScreen('Settings', {
  Component: Settings,
  title: (t) => t('screen.Settings'),
});
