/** Which version waits where, and what the draft's state asks of a person. Chapter 18a section 8.4, chapter 21 section 6. */
import { FaultNote, RefusalNote } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import { Link, Note, Row, Stack, Text } from '@superseo/ui';
import { type Draft, newestOf, shortPrint, type Version, waitingOf } from './draft.ts';

const { useGo } = screenHooks('Draft');

type Requests = ReadPages<DataOf<'main', 'approval.list'>>;

function RequestStatus({ requests }: { requests: Requests }) {
  const { t } = useWords();
  if (requests.state === 'loading' || (requests.state === 'ready' && requests.hasMore))
    return (
      <Text size="small" tone="dim" anchor="requests-loading">
        {t('draft.state.loading_request')}
      </Text>
    );
  if (requests.state === 'refused' && requests.refusal !== null)
    return <RefusalNote refusal={requests.refusal} />;
  if (requests.state === 'failed' && requests.fault !== null)
    return <FaultNote fault={requests.fault} onRetry={requests.retry} />;
  return null;
}

function Waiting({ draft, requests }: { draft: Draft; requests: Requests }) {
  const { t, format } = useWords();
  const go = useGo();
  const waiting = waitingOf(draft);
  if (draft.waiting_approval_id === null || waiting === null) return null;
  const request = requests.items.find(({ id }) => id === draft.waiting_approval_id);
  const current = newestOf(draft);
  const waitsSays =
    request?.waits == null
      ? null
      : request.waits.because === 'never_standing'
        ? t('draft.state.never_standing')
        : request.waits.says;
  return (
    <Note
      state="magenta"
      icon="approve"
      anchor="state-waiting"
      title={t('draft.state.waiting', { version: waiting.version })}
    >
      <Stack gap={4}>
        {request === undefined ? <RequestStatus requests={requests} /> : null}
        {request?.expires_at == null ? null : (
          <Text>
            {t('draft.state.waiting_under', {
              fingerprint: shortPrint(request.fingerprint),
              until: format.dateTime(request.expires_at),
            })}
          </Text>
        )}
        {waitsSays === null ? null : <Text>{t('draft.state.waits_for', { why: waitsSays })}</Text>}
        {current === null || current.id === waiting.id ? null : (
          <Text>{t('draft.state.waiting_newer', { newer: current.version, version: waiting.version })}</Text>
        )}
        <Link href={go.to('ApprovalDetail', { approval: draft.waiting_approval_id })}>
          {t('draft.state.see_request')}
        </Link>
      </Stack>
    </Note>
  );
}

/** An approved text on its way, or one that is out: where it stands now, and what let it go. */
function GoneOut({ draft, requests }: { draft: Draft; requests: Requests }) {
  const { t, format } = useWords();
  const go = useGo();
  const request = requests.items.find(({ state }) => state === 'used' || state === 'approved');
  const own = draft.requests.find(({ state }) => state === 'used' || state === 'approved');
  const standing = request?.standing_approval?.id ?? own?.standing_approval_id ?? null;
  const standingSentence = request?.standing_approval?.sentence ?? null;
  const leaves = request?.leaves_at ?? own?.leaves_at ?? null;
  const isSent = draft.state === 'sent';
  const title =
    isSent && draft.sent_at !== null
      ? t('draft.state.sent', { at: format.dateTime(draft.sent_at) })
      : t(isSent ? 'draft.title.sent' : 'draft.state.approved');
  return (
    <Note state="fair" title={title} anchor="state-gone">
      <Stack gap={4}>
        {request === undefined ? <RequestStatus requests={requests} /> : null}
        {isSent || leaves === null ? null : (
          <Text>{t('draft.state.leaves', { at: format.dateTime(leaves) })}</Text>
        )}
        {standing === null ? null : standingSentence !== null ? (
          <WentOutByItself standing={{ id: standing, name: standingSentence }} />
        ) : (
          <Text>{t('draft.state.under')}</Text>
        )}
        {request?.placement == null && own === undefined && standing === null ? null : (
          <Row wrap gap={12}>
            {request?.placement == null ? null : (
              <Link href={go.to('Placements', { placement: request.placement.id })}>
                {t('draft.state.placement')}
              </Link>
            )}
            {own === undefined ? null : (
              <Link href={go.to('ApprovalDetail', { approval: own.id })}>{t('draft.state.see_request')}</Link>
            )}
            {standing === null ? null : (
              <Link href={go.to('StandingApprovalDetail', { standing })}>
                {t('draft.state.see_standing')}
              </Link>
            )}
          </Row>
        )}
      </Stack>
    </Note>
  );
}

/** The claims that the text does without, and the question that would settle each. Chapter 28 section 4. */
function LeftOut({ draft, version }: { draft: Draft; version: Version }) {
  const { t } = useWords();
  const go = useGo();
  const products = useProducts();
  const { claims_left_out: claims } = version;
  if (claims.length === 0) return null;
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === draft.product_id) : undefined;
  const isAsked = claims.some(({ question_id }) => question_id !== null);
  return (
    <Note
      state="watch"
      icon="help"
      anchor="state-question"
      title={t('draft.state.question', { count: claims.length })}
    >
      <Stack gap={4}>
        {claims.map(({ claim, why }) => (
          <Text key={claim}>{why === null ? claim : `${claim} · ${why}`}</Text>
        ))}
        <Text>{t('draft.state.question_about')}</Text>
        {product === undefined || !isAsked ? null : (
          <Link href={go.to('ProductProfile', { product: product.key })}>
            {t('draft.state.question_open')}
          </Link>
        )}
      </Stack>
    </Note>
  );
}

export function StateLine({
  draft,
  version,
  requests,
}: {
  draft: Draft;
  version: Version | null;
  requests: Requests;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { state, discarded, sent_back_note, stale_reason } = draft;
  const run = newestOf(draft)?.run_id ?? null;
  return (
    <Stack gap={12}>
      {state === 'drafting' ? (
        <Note state="sea" title={t('draft.state.drafting')} anchor="state-drafting">
          <Stack gap={4}>
            <Text>{t('draft.state.drafting_about')}</Text>
            {run === null ? null : <Link href={go.to('RunDetail', { run })}>{t('draft.work')}</Link>}
          </Stack>
        </Note>
      ) : null}
      {state === 'sent_back' ? (
        <Note state="magenta" title={t('draft.state.sent_back')} anchor="state-sent-back">
          <Text>{sent_back_note ?? t('draft.state.sent_back_none')}</Text>
        </Note>
      ) : null}
      {state === 'stale' ? (
        <Note state="watch" title={t('draft.state.stale')} anchor="state-stale">
          <Text>
            {stale_reason === null
              ? t('draft.state.stale_unknown')
              : t('draft.state.stale_why', { why: stale_reason })}
          </Text>
        </Note>
      ) : null}
      {discarded === null ? null : (
        <Note
          anchor="state-discarded"
          title={
            discarded.by === null
              ? t('draft.state.discarded_unknown', { at: format.dateTime(discarded.at) })
              : t('draft.state.discarded', { name: discarded.by.name, at: format.dateTime(discarded.at) })
          }
        />
      )}
      {state === 'approved' || state === 'sent' ? <GoneOut draft={draft} requests={requests} /> : null}
      <Waiting draft={draft} requests={requests} />
      {version === null ? null : <LeftOut draft={draft} version={version} />}
    </Stack>
  );
}
