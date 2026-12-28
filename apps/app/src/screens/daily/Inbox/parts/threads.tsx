/** The filters, and the threads grouped by state. Chapter 18a section 8.6, chapter 21 section 11. */
import { replyKindWord, stateWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Empty,
  Field,
  List,
  ListGroup,
  ListRow,
  Mono,
  ProductDot,
  productColor,
  Row,
  Segments,
  Select,
  Stack,
  Text,
} from '@superseo/ui';
import { beginning, kindLooks, kinds, states, type Thread, wordsOf } from './inbox.ts';

const { useParams, useGo } = screenHooks('Inbox');

type Threads = ReadPages<DataOf<'main', 'thread.list'>>;

/** What became of it without a person, in the order in which it matters. */
export function useDone(): (thread: Thread) => string | null {
  const { t, format } = useWords();
  return ({ done, answered_by_hand_at, closed, state }) => {
    const said = [
      ...(done.do_not_contact ? [t('inbox.done.do_not_contact')] : []),
      ...(done.held_until === null ? [] : [t('inbox.done.held', { day: format.day(done.held_until) })]),
      ...(done.place === 'stopped' ? [t('inbox.done.stopped')] : []),
      ...(done.answered_at === null
        ? []
        : [
            t(done.answered_under === null ? 'inbox.done.answered' : 'inbox.done.answered_under', {
              at: format.dateTime(done.answered_at),
            }),
          ]),
      ...(answered_by_hand_at === null
        ? []
        : [t('inbox.done.by_hand', { at: format.dateTime(answered_by_hand_at) })]),
      ...(closed === null ? [] : [t('inbox.done.closed', { at: format.dateTime(closed.at) })]),
    ];
    if (said.length > 0) return said.join(' · ');
    return state === 'handled' ? t('inbox.done.handled') : null;
  };
}

export function Filters({ threads }: { threads: Threads }) {
  const { t, locale } = useWords();
  const { words } = useEngine();
  const [params, setParams] = useParams();
  const products = useProducts();
  const counts = threads.beside?.counts as
    | (NonNullable<typeof threads.beside>['counts'] & {
        readonly complaint?: number;
        readonly hostile?: number;
      })
    | undefined;
  const items = products.state === 'ready' ? products.data.items : [];
  const withCount = (label: string, count: number | undefined) =>
    count === undefined ? { label } : { label, count: String(count) };
  const flagLabel = (label: string, count: number | undefined) =>
    count === undefined ? label : `${label} (${count})`;
  return (
    <Stack gap={12}>
      <Row wrap gap={12} align="end" justify="spread">
        <Segments
          label={t('inbox.filter.kind')}
          anchor="filter-kind"
          value={
            params.state === 'needs_reading' && params.kind == null ? 'needs_reading' : (params.kind ?? 'all')
          }
          onChange={(choice) => {
            if (choice === 'all') {
              setParams({
                kind: undefined,
                state: params.state === 'needs_reading' ? undefined : params.state,
              });
            } else if (choice === 'needs_reading') {
              setParams({ kind: undefined, state: 'needs_reading' });
            } else {
              setParams({ kind: choice, state: params.state === 'needs_reading' ? undefined : params.state });
            }
          }}
          options={[
            { value: 'all' as const, ...withCount(t('inbox.filter.all'), counts?.all) },
            {
              value: 'needs_reading' as const,
              ...withCount(
                stateWord(locale, 'mail_threads', 'needs_reading'),
                counts?.by_state.needs_reading,
              ),
            },
            ...kinds.map((kind) => ({
              value: kind,
              ...withCount(replyKindWord(locale, kind), counts?.by_kind[kind]),
            })),
          ]}
        />
        <Row wrap gap={8} align="end">
          <Button
            label={flagLabel(t('inbox.filter.complaint'), counts?.complaint)}
            size="small"
            kind={params.is_complaint === true ? 'ink' : 'ghost'}
            onPress={() => setParams({ is_complaint: params.is_complaint === true ? undefined : true })}
            anchor="filter-complaint"
          />
          <Button
            label={flagLabel(t('inbox.filter.hostile'), counts?.hostile)}
            size="small"
            kind={params.is_hostile === true ? 'ink' : 'ghost'}
            onPress={() => setParams({ is_hostile: params.is_hostile === true ? undefined : true })}
            anchor="filter-hostile"
          />
          <Field label={t('inbox.filter.state')}>
            <Select
              anchor="filter-state"
              closeLabel={words('answer.close')}
              value={params.state ?? 'every'}
              onChange={(state) => setParams({ state: state === 'every' ? undefined : state })}
              options={[
                {
                  value: 'every' as const,
                  label:
                    counts === undefined
                      ? t('inbox.filter.all')
                      : t('inbox.filter.every_state', { count: counts.all }),
                },
                ...states.map((state) => ({
                  value: state,
                  label:
                    counts === undefined
                      ? stateWord(locale, 'mail_threads', state)
                      : t('inbox.filter.one_state', {
                          state: stateWord(locale, 'mail_threads', state),
                          count: counts.by_state[state],
                        }),
                })),
              ]}
            />
          </Field>
          {items.length < 2 && params.product == null ? null : (
            <Field label={t('inbox.filter.product')}>
              <Select
                anchor="filter-product"
                closeLabel={words('answer.close')}
                value={params.product ?? ''}
                onChange={(product) => setParams({ product: product === '' ? undefined : product })}
                options={[
                  { value: '', label: t('inbox.filter.every_product') },
                  ...items.map(({ key, name }) => ({ value: key, label: name })),
                ]}
              />
            </Field>
          )}
        </Row>
      </Row>
    </Stack>
  );
}

function ThreadRow({ thread, threads, isOpen }: { thread: Thread; threads: Threads; isOpen: boolean }) {
  const { t, format, locale } = useWords();
  const [params] = useParams();
  const go = useGo();
  const saysDone = useDone();
  const products = useProducts();
  const { person, lead, reply, last_message_at } = thread;
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === thread.product_id) : undefined;
  const kind = reply?.reply_kind ?? null;
  const said = reply === null ? undefined : wordsOf(threads.outside, reply.message_id);
  const title =
    person === null
      ? t('inbox.list.nobody', { lead: lead.name })
      : t('inbox.list.person', { person: person.name, lead: lead.name });
  const done = saysDone(thread);
  const at = reply?.at ?? last_message_at;
  return (
    <ListRow
      top
      anchor={`thread-${thread.id}`}
      title={title}
      lead={<Avatar name={person?.name ?? lead.name} beside />}
      href={go.to('Inbox', { ...params, thread: thread.id })}
      selected={isOpen}
      trail={
        at === null ? undefined : (
          <Mono size="small" tone="faint">
            {format.dateTime(at)}
          </Mono>
        )
      }
    >
      <Stack gap={4}>
        {said === undefined ? null : <Outside text={beginning(said)} short />}
        <Row wrap gap={8}>
          {product === undefined ? null : <ProductDot color={productColor(product.place)} />}
          {kind === null ? (
            <Chip>{t('inbox.list.unsorted')}</Chip>
          ) : (
            <Chip state={kindLooks[kind]}>{replyKindWord(locale, kind)}</Chip>
          )}
          {reply?.to_step == null ? null : (
            <Text size="small" tone="faint">
              {t('inbox.list.step', { step: reply.to_step })}
            </Text>
          )}
          {done === null ? null : (
            <Text size="small" tone="faint">
              {done}
            </Text>
          )}
        </Row>
      </Stack>
    </ListRow>
  );
}

export function ThreadList({ threads, openId }: { threads: Threads; openId: string | undefined }) {
  const { t, format, locale } = useWords();
  const [params, setParams] = useParams();
  const isFiltered =
    params.kind != null ||
    params.state != null ||
    params.product != null ||
    params.is_complaint === true ||
    params.is_hostile === true;
  const counts = threads.beside?.counts;
  const hasFlag = params.is_complaint === true || params.is_hostile === true;
  const all =
    hasFlag || (params.kind != null && params.state != null)
      ? undefined
      : params.kind != null
        ? counts?.by_kind[params.kind]
        : params.state != null
          ? counts?.by_state[params.state]
          : counts?.all;
  return (
    <Card
      title={t('inbox.list.title')}
      level={2}
      note={t('inbox.list.note')}
      body="flush"
      footer={
        threads.hasMore && all !== undefined ? (
          <Text size="small" tone="faint">
            {t('inbox.list.part', {
              shown: format.number(threads.items.length),
              all: format.number(all),
            })}
          </Text>
        ) : undefined
      }
    >
      <ListReading
        read={threads}
        empty={
          isFiltered ? (
            <Empty
              anchor="none-here"
              action={
                <Button
                  label={t('inbox.filter.clear')}
                  onPress={() =>
                    setParams({
                      kind: undefined,
                      state: undefined,
                      product: undefined,
                      is_complaint: undefined,
                      is_hostile: undefined,
                    })
                  }
                />
              }
            >
              {t('inbox.list.none_here')}
            </Empty>
          ) : (
            <Empty icon="inbox">{t('inbox.list.none')}</Empty>
          )
        }
      >
        {(items) => (
          <List label={t('inbox.list.title')}>
            {states.flatMap((state) => {
              const group = items.filter((one) => one.state === state);
              if (group.length === 0) return [];
              return [
                <ListGroup
                  key={state}
                  label={stateWord(locale, 'mail_threads', state)}
                  count={
                    counts === undefined || params.kind != null ? undefined : String(counts.by_state[state])
                  }
                  note={
                    state === 'needs_reading' ? t('inbox.list.reading', { count: group.length }) : undefined
                  }
                />,
                ...group.map((thread) => (
                  <ThreadRow
                    key={thread.id}
                    thread={thread}
                    threads={threads}
                    isOpen={thread.id === openId}
                  />
                )),
              ];
            })}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
