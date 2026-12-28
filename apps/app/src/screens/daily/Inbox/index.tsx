/** Inbox: `/inbox` and `/inbox/:thread`. Chapter 18a section 8.6. */
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Cols, Note, PageHead, Stack, useTheme } from '@superseo/ui';
import { HandledAlone, UnderPosts } from './parts/alone.tsx';
import { isWaiting, threadEvents } from './parts/inbox.ts';
import { OpenThread } from './parts/thread.tsx';
import { Filters, ThreadList } from './parts/threads.tsx';
import { Mailboxes, Tripped } from './parts/top.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Inbox');

function InboxPage() {
  const { t } = useWords();
  const go = useGo();
  const [params] = useParams();
  const { width } = useTheme();
  const products = useProducts();
  const product =
    products.state === 'ready' ? products.data.items.find(({ key }) => key === params.product) : undefined;
  // The address names a product by its key. Until the products are read, nothing is asked.
  const isNamed = params.product == null || products.state === 'ready';
  const ofProduct = product === undefined ? {} : { product_id: product.id };
  const mailboxes = useRead(
    'outreach.mailbox_list',
    {
      states: [
        'connecting',
        'checks_failing',
        'ramping',
        'sending',
        'paused_itself',
        'paused',
        'reconnect_needed',
      ],
    },
    { events: ['mailbox.*', 'connection.*'] },
  );
  const threads = useReadPages(
    'thread.list',
    isNamed
      ? ({
          ...ofProduct,
          ...(params.kind == null ? {} : { kinds: [params.kind] }),
          ...(params.state == null ? {} : { states: [params.state] }),
          ...(params.is_complaint === true ? { is_complaint: true } : {}),
          ...(params.is_hostile === true ? { is_hostile: true } : {}),
        } as Parameters<typeof useReadPages<'thread.list'>>[1])
      : null,
    // Beside an open thread the list stays still, and a new reply waits behind "1 new".
    { events: threadEvents, hold: params.thread != null },
  );
  // Omit product_id so org-wide standing approvals (product_id: null) are returned and filtered here.
  const standingsRead = useReadPages(
    'standing.list',
    isNamed ? { kinds: ['email_answer', 'email_first'], states: ['active', 'paused'], limit: 50 } : null,
    { events: ['standing.*', 'mailbox.*'] },
  );
  useEveryPage(standingsRead);
  const matchingStandings = standingsRead.items.filter(
    ({ product_id }) => product === undefined || product_id === null || product_id === product.id,
  );
  const standings = {
    ...standingsRead,
    items: matchingStandings,
  } as typeof standingsRead;
  const answers = {
    ...standingsRead,
    items: matchingStandings.filter(({ kind }) => kind === 'email_answer'),
  } as typeof standingsRead;
  const counts = threads.beside?.counts.by_state;
  const waiting =
    counts === undefined ? null : counts.needs_reading + counts.needs_answer + counts.answer_waiting;
  // Where both fit, the first one that waits for a person is open before any is chosen.
  const first = threads.items.find(({ state }) => isWaiting(state))?.id;
  const openId = params.thread ?? (width === 'wide' ? first : undefined);
  // One column has room for the list or for the thread, never for both.
  const isNarrow = width !== 'wide';
  const list = (
    <Stack>
      <Filters threads={threads} />
      <ThreadList threads={threads} openId={openId} />
    </Stack>
  );
  const bottom = (
    <Cols min={420} gap={16}>
      <HandledAlone ofProduct={isNamed ? ofProduct : null} standings={answers} />
      <UnderPosts ofProduct={isNamed ? ofProduct : null} />
    </Cols>
  );
  const thread =
    openId === undefined ? null : (
      <OpenThread key={openId} id={openId} around={threads.items} standings={standings.items} />
    );
  return (
    <Stack gap={24}>
      <PageHead
        title={
          waiting === null
            ? t('screen.Inbox')
            : waiting === 0
              ? t('inbox.title.none')
              : t('inbox.title.waiting', { count: waiting })
        }
        sub={t('inbox.sub')}
        actions={<Button label={t('inbox.leads')} icon="user" href={go.to('Leads')} />}
      />
      {isNamed && params.product != null && product === undefined ? (
        <Note anchor="no-product">{t('inbox.filter.no_product')}</Note>
      ) : null}
      <Mailboxes read={mailboxes} />
      <Tripped standings={standings.items} />
      {openId === undefined ? (
        <Stack gap={24}>
          {list}
          {bottom}
        </Stack>
      ) : isNarrow ? (
        thread
      ) : (
        <Stack gap={24}>
          <Cols min={420} gap={16}>
            {list}
            {thread}
          </Cols>
          {bottom}
        </Stack>
      )}
    </Stack>
  );
}

export default defineScreen('Inbox', { Component: InboxPage, title: (t) => t('screen.Inbox') });
