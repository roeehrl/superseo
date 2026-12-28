/** Knowledge review: `/knowledge`. Chapter 18b section 5.12. */
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Kpis, MainAside, Note, PageHead, Row, Stack } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { BrowseCard, ItemDrawer } from './parts/browse.tsx';
import { DecidedCard } from './parts/decided.tsx';
import { ProposeModal, ResearchModal } from './parts/modals.tsx';
import { ProposalPanel } from './parts/proposal.tsx';
import { HoldingsCard, OriginsCard, QueueCard } from './parts/queue.tsx';
import type { KnowledgeList } from './parts/types.ts';

const { useReadPages, useParams } = screenHooks('AdminKnowledge');

function AdminKnowledge() {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [params, setParams] = useParams();
  const [proposeOpen, setProposeOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [numbers, setNumbers] = useState<KnowledgeList['numbers'] | undefined>(undefined);
  const [hasAutoSelection, setHasAutoSelection] = useState(false);

  const queue = useReadPages(
    'review.list',
    {
      view: 'waiting',
      limit: 20,
      ...(params.source === 'all' ? {} : { source: params.source }),
    },
    {
      hold: params.proposal !== null || hasAutoSelection,
      events: [
        'proposal.proposed',
        'proposal.comparing',
        'proposal.compared',
        'proposal.approved',
        'proposal.rejected',
        'proposal.asked',
        'proposal.expired',
        'proposal.rolled_back',
      ],
    },
  );

  useEffect(() => {
    setHasAutoSelection(queue.items.length > 0);
  }, [queue.items.length]);

  // Also read summary numbers from knowledge.list so KPIs and holdings bars render immediately.
  const knowledgeSummary = useReadPages(
    'knowledge.list',
    { limit: 1 },
    { events: ['knowledge.changed', 'knowledge.due', 'knowledge.verified', 'knowledge.retired'] },
  );

  const beside = queue.beside;
  const hasQueueCounts = beside != null;
  const waitingCounts = beside?.waiting ?? null;
  const decidedCounts = beside?.decided ?? null;
  const nextResearch = beside?.next_research ?? null;
  const kpiNumbers = numbers ?? knowledgeSummary.beside?.numbers;

  const selectedProposalId = params.proposal ?? queue.items[0]?.id ?? null;

  const title =
    !hasQueueCounts || waitingCounts === null
      ? t('adminKnowledge.title.loading')
      : waitingCounts.all === 0
        ? t('adminKnowledge.title.none')
        : t('adminKnowledge.title.waiting', { count: waitingCounts.all });

  const decidedTotal =
    decidedCounts === null
      ? null
      : decidedCounts.approved + decidedCounts.rejected + decidedCounts.rolled_back;

  const summaryError = knowledgeSummary.state === 'failed' || knowledgeSummary.state === 'refused';

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminKnowledge.eyebrow', {
          waiting: waitingCounts?.all ?? '—',
          stale: kpiNumbers?.stale ?? '—',
        })}
        title={title}
        sub={t('adminKnowledge.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={
                kpiNumbers === undefined
                  ? t('adminKnowledge.actions.browse_plain')
                  : t('adminKnowledge.actions.browse', { count: kpiNumbers.total })
              }
              icon="library"
              anchor="browse-toggle"
              onPress={() => setBrowseOpen(!browseOpen)}
            />
            <Button
              label={t('adminKnowledge.actions.propose')}
              icon="edit"
              anchor="propose-open"
              onPress={() => setProposeOpen(true)}
            />
            <Button
              label={t('adminKnowledge.actions.research')}
              icon="search"
              anchor="research-open"
              onPress={() => setResearchOpen(true)}
            />
          </Row>
        }
      />

      {summaryError ? (
        <Note
          state="watch"
          title={t('adminKnowledge.kpi.summary_error')}
          anchor="knowledge-summary-error"
          actions={
            knowledgeSummary.state === 'failed' ? (
              <Button label={words('fault.retry')} size="small" onPress={knowledgeSummary.retry} />
            ) : undefined
          }
        />
      ) : null}

      <Kpis
        items={[
          {
            key: 'total',
            label: t('adminKnowledge.kpi.total'),
            value: kpiNumbers === undefined ? '—' : format.number(kpiNumbers.total),
            source: t('adminKnowledge.kpi.total_src'),
          },
          {
            key: 'waiting',
            label: t('adminKnowledge.kpi.waiting'),
            value: waitingCounts === null ? '—' : format.number(waitingCounts.all),
            source:
              waitingCounts === null
                ? t('adminKnowledge.kpi.waiting_src')
                : t('adminKnowledge.kpi.waiting_note', {
                    research: waitingCounts.research,
                    results: waitingCounts.results,
                    dated: waitingCounts.dated,
                    admin: waitingCounts.admin,
                  }),
          },
          {
            key: 'decided',
            label: t('adminKnowledge.kpi.decided'),
            value: decidedTotal === null ? '—' : format.number(decidedTotal),
            source:
              decidedCounts === null
                ? t('adminKnowledge.kpi.decided_src')
                : t('adminKnowledge.kpi.decided_note', {
                    approved: decidedCounts.approved,
                    rejected: decidedCounts.rejected,
                    rolled_back: decidedCounts.rolled_back,
                  }),
          },
          {
            key: 'stale',
            label: t('adminKnowledge.kpi.stale'),
            value: kpiNumbers === undefined ? '—' : format.number(kpiNumbers.stale),
            source: t('adminKnowledge.kpi.stale_note'),
          },
        ]}
      />

      <MainAside
        aside={
          <Stack gap={16}>
            <QueueCard
              read={queue}
              waitingCounts={waitingCounts}
              nextResearch={nextResearch}
              selectedId={selectedProposalId}
              sourceFilter={params.source}
            />
            <OriginsCard waitingCounts={waitingCounts} nextResearch={nextResearch} />
            <HoldingsCard numbers={kpiNumbers} />
          </Stack>
        }
      >
        <ProposalPanel proposalId={selectedProposalId} queue={queue.items} queueState={queue.state} />
      </MainAside>

      {browseOpen ? <BrowseCard onNumbers={setNumbers} /> : null}

      <DecidedCard />

      <ProposeModal
        key={proposeOpen ? 'propose-open' : 'propose-closed'}
        open={proposeOpen}
        onClose={() => setProposeOpen(false)}
      />
      <ResearchModal
        key={researchOpen ? 'research-open' : 'research-closed'}
        open={researchOpen}
        onClose={() => setResearchOpen(false)}
      />

      {params.item === null ? null : (
        <ItemDrawer itemId={params.item} onClose={() => setParams({ item: null })} />
      )}
    </Stack>
  );
}

export default defineScreen('AdminKnowledge', {
  Component: AdminKnowledge,
  title: (t) => t('screen.AdminKnowledge'),
});
