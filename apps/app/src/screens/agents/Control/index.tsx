/** Control: `/agents/control`. Chapter 18b section 2.5. */
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, MainAside, PageHead, Stack } from '@superseo/ui';
import { useState } from 'react';
import { BudgetsCard, DirectivesCard, LedgerCard, QuotasCard, ShowingLevelCard } from './parts/finance.tsx';
import { AutonomyCard, BreakpointsCard, DecidedWithoutYouCard } from './parts/rules.tsx';
import { type LedgerGroup, ledgerGroupValues } from './parts/shared.ts';
import { LastStopsCard, RunsAloneCard, SwitchesCard } from './parts/top.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Control');

function Control() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [directiveProductId, setDirectiveProductId] = useState<string | null>(null);

  const ledgerGroup: LedgerGroup =
    params.ledger !== null && ledgerGroupValues.includes(params.ledger) ? params.ledger : 'agent_type';

  const runwayRead = useRead('queue.runway_get', {}, { events: ['standing.*', 'pause.*', 'product.*'] });
  const standingsRead = useReadPages('standing.list', { limit: 100 }, { events: ['standing.*'] });
  useEveryPage(standingsRead);

  const orgRead = useRead('org.get', {}, { events: ['pause.*'] });
  const productsRead = useReadPages('product.list', { limit: 50 }, { events: ['product.*', 'pause.*'] });
  const products = productsRead.items;
  const chosenProdId = directiveProductId ?? products[0]?.id ?? null;

  const settingsRead = useRead('settings.get', {}, { events: ['pause.*'] });
  const decisionsRead = useReadPages('decision.list', { limit: 50 }, { events: ['decision.*'] });
  const stoppedRunsRead = useReadPages(
    'run.list',
    { limit: 10, stopped_by: ['breakpoint', 'budget'], order: 'last_stop' },
    { events: ['run.*'] },
  );
  const agentRead = useRead(
    'agent.get',
    chosenProdId ? { agent_type: 'supervisor', product_id: chosenProdId } : null,
    { events: ['run.*'] },
  );
  const budgetRead = useRead('budget.get', {}, { events: ['budget.*', 'run.*'] });
  const ledgerRead = useRead(
    'budget.ledger',
    { group_by: ledgerGroup, by_day: true },
    { events: ['budget.*', 'run.*'] },
  );
  const quotaRead = useRead('budget.quota_get', {}, { events: ['run.*'] });
  const prefsRead = useRead('gui.prefs_get', {}, { events: [] });

  const outboundPaused = orgRead.state === 'ready' && orgRead.data.pauses.outbound.is_on;
  const standingCounts = standingsRead.beside?.counts ?? null;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('control.eyebrow')}
        title={t('control.title')}
        sub={t('control.sub')}
        actions={
          <>
            <Button label={t('control.standing.open')} href={go.to('StandingApprovals', {})} />
            <Button label={t('control.ledger.open_data')} kind="ghost" href={go.to('Data', {})} />
          </>
        }
      />

      <RunsAloneCard
        runwayRead={runwayRead}
        standings={standingsRead.items}
        standingCounts={standingCounts}
        outboundPaused={outboundPaused}
      />

      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            <ShowingLevelCard read={prefsRead} />
            <QuotasCard read={quotaRead} />
            <LastStopsCard runs={stoppedRunsRead.items} />
            <DirectivesCard
              products={products}
              selectedProductId={chosenProdId}
              onSelectProduct={setDirectiveProductId}
              agentRead={agentRead}
            />
          </Stack>
        }
      >
        <Stack gap={16}>
          <SwitchesCard orgRead={orgRead} products={products} />
          <AutonomyCard settingsRead={settingsRead} activeStandingCount={standingCounts?.active ?? 0} />
          <BreakpointsCard settingsRead={settingsRead} />
          <DecidedWithoutYouCard settingsRead={settingsRead} decisions={decisionsRead.items} />
          <BudgetsCard read={budgetRead} />
          <LedgerCard
            read={ledgerRead}
            groupBy={ledgerGroup}
            onGroupChange={(next) => setParams({ ledger: next })}
          />
        </Stack>
      </MainAside>
    </Stack>
  );
}

export default defineScreen('Control', {
  Component: Control,
  title: (t) => t('screen.Control'),
});
