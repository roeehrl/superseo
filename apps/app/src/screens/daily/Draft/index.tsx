/** Draft: `/drafts/:draft`. Chapter 18a section 8.4. */
import { checkWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useCrumbs, useProducts } from '@superseo/screens/shell';
import { WalkEnd } from '@superseo/screens/walk';
import { Button, Cols, MainAside, PageHead, ProductDot, productColor, Row, Stack } from '@superseo/ui';
import { useCallback, useEffect, useState } from 'react';
import { EightChecks } from './parts/checks.tsx';
import {
  type Draft,
  draftEvents,
  draftReads,
  isClosed,
  newestOf,
  stopsOf,
  type Version,
  versionOf,
  waitingOf,
} from './parts/draft.ts';
import { Compare, Versions } from './parts/history.tsx';
import { Preview, TheLink, ThePlace } from './parts/place.tsx';
import { WhenYouAsk } from './parts/release.tsx';
import { StateLine } from './parts/state.tsx';
import { TheText } from './parts/text.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Draft');

/** Its state in a sentence. Of the newest version, whichever one is open. */
function useTitle(draft: Draft | null): string {
  const { t } = useWords();
  if (draft === null) return t('screen.Draft');
  const current = newestOf(draft);
  switch (draft.state) {
    case 'drafting':
      return current?.check_state === 'checking'
        ? t('draft.title.checking', { version: current.version })
        : t('draft.title.drafting');
    case 'flagged': {
      if (current === null) return t('draft.title.not_run');
      const count = stopsOf(current).length;
      if (count > 0) return t('draft.title.flagged', { count });
      return current.checks.some(({ state }) => state === 'fail')
        ? t('draft.title.flagged', { count: 1 })
        : t('draft.title.not_run');
    }
    case 'ready':
      return t('draft.title.ready');
    case 'waiting_approval': {
      const waiting = waitingOf(draft);
      if (waiting === null) return t('draft.title.ready');
      return current === null || current.id === waiting.id
        ? t('draft.title.waiting', { version: waiting.version })
        : t('draft.title.newer', { version: waiting.version, newer: current.version });
    }
    case 'sent_back':
      return t('draft.title.sent_back');
    case 'approved':
      return t('draft.title.approved');
    case 'sent':
      return t('draft.title.sent');
    case 'stale':
      return t('draft.title.stale');
    case 'discarded':
      return t('draft.title.discarded');
  }
}

/** Why no yes can be asked for this version now. The server decides, and this says it before the press. */
function useWhyNotAsk(draft: Draft, version: Version | null): string | undefined {
  const { t, locale } = useWords();
  if (version === null) return t('draft.request.not.drafting');
  if (version.id !== newestOf(draft)?.id) return t('draft.request.not.older');
  if (waitingOf(draft)?.id === version.id) return t('draft.request.not.waits');
  if (draft.state === 'drafting' && version.check_state !== 'checking')
    return t('draft.request.not.drafting');
  if (draft.state === 'sent_back') return t('draft.request.not.sent_back');
  if (draft.state === 'stale') return t('draft.request.not.stale');
  const [stop] = stopsOf(version);
  if (stop !== undefined)
    return t('draft.request.not.flagged', {
      number: stop.check.number,
      check: checkWord(locale, stop.check.key),
    });
  const failed = version.checks.find(({ state }) => state === 'fail');
  if (failed !== undefined)
    return t('draft.request.not.flagged', {
      number: failed.number,
      check: checkWord(locale, failed.key),
    });
  if (version.check_state === 'checking') return t('draft.request.not.checking');
  if (version.check_state === 'not_run') return t('draft.request.not.not_run');
  const reviewer = version.checks.find(({ key }) => key === 'reviewer');
  return reviewer?.state === 'pending' ? t('draft.request.not.reviewer') : undefined;
}

function Actions({ draft, version, acts }: { draft: Draft; version: Version | null; acts: Acts }) {
  const { t } = useWords();
  const go = useGo();
  const whyNot = useWhyNotAsk(draft, version);
  const run = version?.run_id ?? null;
  return (
    <>
      {run === null ? null : (
        <Button label={t('draft.work')} kind="ghost" icon="pulse" href={go.to('RunDetail', { run })} />
      )}
      <ActButton
        act={acts.discuss}
        input={{ anchor: { kind: 'draft', id: draft.id } }}
        label={t('draft.discuss')}
        icon="chat"
        anchor="discuss"
        elsewhere
      />
      {isClosed(draft) && draft.state !== 'drafting' ? null : (
        <ActButton
          act={acts.request}
          input={{ draft_version_id: version?.id ?? draft.id }}
          label={t('draft.request.label')}
          kind="primary"
          iconEnd="arrow"
          anchor="request-approval"
          disabled={whyNot !== undefined}
          reason={whyNot}
          elsewhere
        />
      )}
    </>
  );
}

function useActs() {
  const go = useGo();
  return {
    save: useAct('draft.save', { refresh: draftReads }),
    confirm: useAct('fact.confirm', { refresh: draftReads }),
    request: useAct('approval.request', { refresh: draftReads }),
    discard: useAct('draft.discard', { refresh: draftReads, onDone: () => go('Main') }),
    discuss: useAct('chat.thread_open', { onDone: ({ thread_id }) => go('Chats', { thread: thread_id }) }),
  };
}
type Acts = ReturnType<typeof useActs>;

/** What each act of the page answered. The rows that they came from may be gone by then. */
function Answers({ acts, standingName }: { acts: Acts; standingName: (id: string) => string | undefined }) {
  const { t } = useWords();
  const { confirm } = acts;
  if (Object.values(acts).every(({ now }) => now.state === 'idle')) return null;
  return (
    <Stack gap={8}>
      <ActAnswer
        act={acts.request}
        label={t('draft.request.label')}
        done={t('draft.request.done')}
        standing={standingName}
      />
      <ActAnswer act={acts.save} label={t('draft.text.save')} done={t('draft.text.saved')} />
      <ActAnswer
        act={confirm}
        label={t('draft.fact.confirm')}
        done={
          confirm.now.state === 'ok'
            ? t('draft.fact.confirmed', { count: confirm.now.data.drafts_checked_again })
            : undefined
        }
      />
      <ActAnswer act={acts.discuss} label={t('draft.discuss')} />
      <ActAnswer act={acts.discard} label={t('draft.discard')} />
    </Stack>
  );
}

function OneDraft({
  draft,
  acts,
  onMeta,
}: {
  draft: Draft;
  acts: Acts;
  onMeta: (meta: { campaignName: string | null; standing: ReadonlyMap<string, string> }) => void;
}) {
  const { t } = useWords();
  const [params] = useParams();
  const version = versionOf(draft, params.version);
  const venue = useRead('venue.get', { venue_id: draft.venue_id }, { events: ['venue.*', 'placement.*'] });
  const account = useRead(
    'account.get',
    draft.account_id === null ? null : { account_id: draft.account_id },
    {
      events: ['placement.*', 'pause.*'],
    },
  );
  const requests = useReadPages('approval.list', { draft_id: draft.id }, { events: ['approval.*'] });
  useEveryPage(requests);
  const standings = useReadPages(
    'standing.list',
    { venue_id: draft.venue_id, states: ['active', 'paused'], limit: 50 },
    { events: ['standing.*'] },
  );
  useEveryPage(standings);
  useEffect(() => {
    const campaignName =
      requests.items.find((row) => row.campaign?.name !== undefined)?.campaign?.name ?? null;
    const entries: [string, string][] = [];
    for (const row of standings.items) entries.push([row.id, row.sentence]);
    for (const row of requests.items) {
      if (row.standing_approval !== null)
        entries.push([row.standing_approval.id, row.standing_approval.sentence]);
    }
    const map = new Map(entries);
    onMeta({ campaignName, standing: map });
  }, [onMeta, requests.items, standings.items]);
  const place = venue.state === 'ready' ? venue.data : null;
  const fixes = { save: acts.save, confirm: acts.confirm };
  const canDiscard = draft.state !== 'approved' && draft.state !== 'sent' && draft.state !== 'discarded';
  return (
    <Stack gap={24}>
      <StateLine draft={draft} version={version} requests={requests} />
      {version === null ? null : (
        <MainAside
          width="wide"
          aside={
            <Stack>
              <EightChecks draft={draft} version={version} />
              <ThePlace draft={draft} venue={venue} account={account} />
              <TheLink draft={draft} />
              {isClosed(draft) && draft.state !== 'drafting' ? null : (
                <WhenYouAsk draft={draft} version={version} requests={requests} />
              )}
            </Stack>
          }
        >
          <Stack>
            <TheText draft={draft} version={version} venue={place} fixes={fixes} />
            <Compare draft={draft} open={version} venue={place} save={acts.save} />
            <Cols min={340}>
              <Versions draft={draft} open={version} />
              <Preview
                draft={draft}
                version={version}
                venue={place}
                account={account.state === 'ready' ? account.data : null}
              />
            </Cols>
          </Stack>
        </MainAside>
      )}
      {canDiscard ? (
        <Row>
          <ActButton
            act={acts.discard}
            input={{ draft_id: draft.id }}
            label={t('draft.discard')}
            kind="ghost"
            icon="trash"
            anchor="discard"
            elsewhere
          />
        </Row>
      ) : null}
    </Stack>
  );
}

function DraftPage() {
  const { t, format } = useWords();
  const [params] = useParams();
  const go = useGo();
  const read = useRead('draft.get', { draft_id: params.draft }, { events: draftEvents });
  const products = useProducts();
  const acts = useActs();
  const [meta, setMeta] = useState<{ campaignName: string | null; standing: ReadonlyMap<string, string> }>({
    campaignName: null,
    standing: new Map(),
  });
  const handleMeta = useCallback(
    (next: { campaignName: string | null; standing: ReadonlyMap<string, string> }) =>
      setMeta((prev) => {
        if (prev.campaignName === next.campaignName && prev.standing.size === next.standing.size) {
          let same = true;
          for (const [id, sentence] of next.standing) {
            if (prev.standing.get(id) !== sentence) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return next;
      }),
    [],
  );
  const standingName = useCallback((id: string) => meta.standing.get(id), [meta.standing]);
  const draft = read.state === 'ready' ? read.data : null;
  const title = useTitle(draft);
  // Where a place wants no drafted text, this is a brief for the person who writes it.
  const isBrief = draft?.kind === 'brief';
  const { address, to } = go;
  const brief = to('Brief', { draft: params.draft, walk: params.walk });
  useEffect(() => {
    if (isBrief) address(brief, { replace: true });
  }, [isBrief, brief, address]);
  const version = draft === null ? null : versionOf(draft, params.version);
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === draft?.product_id) : undefined;
  useCrumbs(
    product === undefined || draft === null
      ? null
      : [
          { label: product.name, href: go.to('ProductOverview', { product: product.key }) },
          ...(draft.campaign_id === null
            ? []
            : [
                {
                  label: meta.campaignName ?? t('screen.Campaign'),
                  href: go.to('Campaign', { product: product.key, campaign: draft.campaign_id }),
                },
              ]),
        ],
  );
  const eyebrow = [product?.name, draft?.venue.name, draft?.title].filter((part) => part !== undefined);
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={draft === null ? undefined : eyebrow.join(' · ')}
        lead={product === undefined ? undefined : <ProductDot color={productColor(product.place)} />}
        title={title}
        sub={
          draft === null
            ? undefined
            : version === null
              ? t('draft.sub.none')
              : t('draft.sub.version', {
                  version: version.version,
                  name: version.author?.name ?? t('draft.sub.nobody'),
                  at: format.dateTime(version.created_at),
                })
        }
        actions={
          draft === null || isBrief ? undefined : <Actions draft={draft} version={version} acts={acts} />
        }
      />
      <Answers acts={acts} standingName={standingName} />
      <Reading read={read}>
        {(data) => (isBrief ? null : <OneDraft draft={data} acts={acts} onMeta={handleMeta} />)}
      </Reading>
      <WalkEnd walk={params.walk} id={params.draft} />
    </Stack>
  );
}

export default defineScreen('Draft', {
  Component: DraftPage,
  title: (t) => t('screen.Draft'),
});
