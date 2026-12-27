/** Customers: `/customers` and `/customers/:org`. Chapter 18b section 5.2. */
import { Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, MainAside, PageHead, Stack } from '@superseo/ui';
import { useState } from 'react';
import { RunningAlone } from './parts/alone.tsx';
import { Changes } from './parts/changes.tsx';
import type { CustomerList, Detail, Plan } from './parts/customer.ts';
import { Delete } from './parts/delete.tsx';
import { InviteDrawer } from './parts/invite.tsx';
import { WhatItSees } from './parts/level.tsx';
import { Limits, PlanCard } from './parts/limits.tsx';
import { Organizations } from './parts/list.tsx';
import { Notes } from './parts/notes.tsx';
import { Identity } from './parts/one.tsx';
import { Plans } from './parts/plans.tsx';
import { Requests } from './parts/requests.tsx';
import { Switches } from './parts/switches.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AdminCustomers');

function useTitle(totals: CustomerList['totals'] | undefined, detail: Detail | null): string {
  const { t } = useWords();
  if (detail !== null) {
    const { name, state, health } = detail;
    if (state === 'suspended') return t('adminCustomers.title.suspended', { name });
    if (totals?.organizations === 1) return t('adminCustomers.title.only', { name });
    return health.state === 'ok'
      ? t('adminCustomers.title.well', { name })
      : t('adminCustomers.title.look', { name, count: health.signs.length });
  }
  if (totals === undefined) return t('screen.AdminCustomers');
  return [
    t('adminCustomers.title.all', { count: totals.organizations }),
    ...(totals.suspended === 0 ? [] : [t('adminCustomers.title.of_them', { count: totals.suspended })]),
  ].join(' ');
}

function One({ org, plans, onRead }: { org: string; plans: readonly Plan[]; onRead: ReadOf }) {
  const { t } = useWords();
  const go = useGo();
  const isGone = onRead.state === 'refused' && onRead.refusal.reason === 'not_found';
  if (isGone)
    return (
      <Card>
        <Empty
          icon="building"
          anchor="no-organization"
          action={<Button label={t('adminCustomers.one.to_list')} href={go.to('AdminCustomers')} />}
        >
          {t('adminCustomers.one.gone')}
        </Empty>
      </Card>
    );
  return (
    <Reading read={onRead}>
      {(detail) => (
        <Stack key={org}>
          <Identity detail={detail} />
          <Requests org={org} />
          <MainAside
            width="wide"
            aside={
              <Stack>
                <PlanCard detail={detail} plans={plans} />
                <Switches org={detail} />
                <Notes detail={detail} />
                <Changes org={org} />
              </Stack>
            }
          >
            <Stack>
              <Limits detail={detail} />
              <WhatItSees org={org} name={detail.name} />
              <RunningAlone alone={detail.running_alone} />
              <Delete detail={detail} />
            </Stack>
          </MainAside>
        </Stack>
      )}
    </Reading>
  );
}
type ReadOf = ReturnType<typeof useCustomer>;
// The platform's stream has no event of a customer, so an act of the page is what reads one again.
const useCustomer = (org: string | null) =>
  useRead('customer.get', org === null ? null : { org_id: org }, { events: [] });

function AdminCustomers() {
  const { t } = useWords();
  const [params] = useParams();
  const { org, plan, state } = params;
  const list = useReadPages(
    'customer.list',
    {
      limit: 25,
      ...(plan === null ? {} : { plan }),
      // The server says so, in its words, where the address names a state that no organization has.
      ...(state === null ? {} : { state: state as 'active' | 'suspended' }),
    },
    { events: [] },
  );
  const plansRead = useRead('plan.list', {}, { events: [] });
  const plans = plansRead.data?.plans ?? [];
  const totals = list.beside?.totals;
  // With one organization the screen opens on it.
  const only = totals?.organizations === 1 ? (list.items[0]?.id ?? null) : null;
  const chosen = org ?? only;
  const read = useCustomer(chosen);
  const why = useWhyNot('customer.invite');
  const [isInviting, setInviting] = useState(false);
  const title = useTitle(totals, chosen === null ? null : (read.data ?? null));
  const organizations = <Organizations list={list} plans={plans} selected={chosen} />;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminCustomers.eyebrow')}
        title={title}
        sub={t('adminCustomers.sub')}
        actions={
          <Button
            label={t('adminCustomers.invite.title')}
            icon="plus"
            anchor="invite-open"
            disabled={why !== null}
            reason={why ?? undefined}
            onPress={() => setInviting(true)}
          />
        }
      />
      {/* An organization that the address names comes first. The one that is alone stands under its list. */}
      {org === null ? organizations : null}
      {chosen === null ? null : <One org={chosen} plans={plans} onRead={read} />}
      {org === null ? null : organizations}
      <MainAside width="wide" aside={<Switches org={null} />}>
        <Reading read={plansRead}>{(data) => <Plans plans={data.plans} />}</Reading>
      </MainAside>
      {isInviting ? <InviteDrawer plans={plans} onClose={() => setInviting(false)} /> : null}
    </Stack>
  );
}

export default defineScreen('AdminCustomers', {
  Component: AdminCustomers,
  title: (t) => t('screen.AdminCustomers'),
});
