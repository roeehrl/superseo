/** What would move faster with the person, in the three groups of the queue. None of them stops the rest. */
import type { approvalWaitsBecause } from '@superseo/api-contract/manifest/machines/approval_request';
import { ListReading, Reading } from '@superseo/screens/answer';
import { type Read, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { DecisionWaits, RouteMark, TierMark, useLeftWords } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Badge,
  Button,
  Card,
  Chip,
  Col,
  Empty,
  List,
  ListRow,
  ProductDot,
  productColor,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import type { ReactNode } from 'react';
import { LeaveUntil } from './leave.tsx';
import type { Sheet } from './sheet.tsx';
import {
  type Queue as Data,
  type Group,
  type GroupWord,
  groupOf,
  type Notice,
  type Other,
  productOf,
  separator,
  type Task,
  usePageOf,
} from './today.ts';

const { useReadPages, useGo, useParams } = screenHooks('PhoneToday');

const words = ['approve', 'by_hand', 'unblock'] as const satisfies readonly GroupWord[];
const titles = {
  approve: 'phoneToday.group.approve',
  by_hand: 'phoneToday.group.by_hand',
  unblock: 'phoneToday.group.unblock',
} as const satisfies Record<GroupWord, string>;
const abouts = {
  approve: 'phoneToday.group.approve_about',
  by_hand: 'phoneToday.group.by_hand_about',
  unblock: 'phoneToday.group.unblock_about',
} as const satisfies Record<GroupWord, string>;

const becauses = {
  no_standing: 'phoneToday.because.no_standing',
  standing_paused: 'phoneToday.because.standing_paused',
  never_standing: 'phoneToday.because.never_standing',
  check: 'phoneToday.because.check',
  second_reader: 'phoneToday.because.second_reader',
  agent_text: 'phoneToday.because.agent_text',
  breakpoint: 'phoneToday.because.breakpoint',
  pause: 'phoneToday.because.pause',
} as const satisfies Record<(typeof approvalWaitsBecause)[number]['key'], string>;
const isBecause = (why: string | null): why is keyof typeof becauses => why !== null && why in becauses;

type Waiting = NonNullable<Task['approval']>;

interface Shared {
  readonly products: readonly Product[];
  /** The open notices that ask for a yes, for "Leave it until". */
  readonly asks: readonly Notice[];
  readonly open: (sheet: Sheet) => void;
  readonly last: boolean;
}

/** Why it still asks for a yes, until when, and the way to leave its nudges. */
function WhyYes({ approval, title, asks }: { approval: Waiting; title: string; asks: readonly Notice[] }) {
  const { t, format } = useWords();
  const leftWords = useLeftWords();
  const notice = asks.find(({ record }) => record.id === approval.id);
  const { waits_because: why, second_reader_reason: reason, expires_at } = approval;
  return (
    <>
      {isBecause(why) ? <Text size="small">{t(becauses[why])}</Text> : null}
      {reason === null ? null : (
        <Text size="small" tone="dim">
          {reason}
        </Text>
      )}
      {expires_at === null ? null : (
        <Text size="small" tone="dim">
          {t('phoneToday.expires', { at: format.dateTime(expires_at) })}
        </Text>
      )}
      {notice?.left?.is_on === true ? (
        <Text size="small" tone="dim">
          {leftWords(notice.left)}
        </Text>
      ) : null}
      {notice === undefined ? null : <LeaveUntil notice={notice} title={title} />}
    </>
  );
}

function useMeta() {
  const { t } = useWords();
  return (...parts: (string | null | undefined | { minutes: number | null })[]) =>
    parts
      .flatMap((part) => {
        if (part === null || part === undefined) return [];
        if (typeof part === 'string') return [part];
        return part.minutes === null || part.minutes === 0
          ? []
          : [t('phoneToday.minutes', { count: part.minutes })];
      })
      .join(separator);
}

const dotOf = (product: Product | undefined): { lead?: ReactNode } =>
  product === undefined ? {} : { lead: <ProductDot color={productColor(product.place)} /> };

function TaskRow({ task, products, asks, open, last }: Shared & { task: Task }) {
  const { t, format } = useWords();
  const pageOf = usePageOf();
  const metaOf = useMeta();
  const { id, title, reason, route, text_tier, venue, minutes, approval, handoff } = task;
  const product = productOf(products, task.product_id);
  const page = pageOf.ofTask(task, false);
  return (
    <ListRow
      anchor={`task-${id}`}
      title={title}
      top
      last={last}
      {...dotOf(product)}
      {...(page === null ? { onPress: () => open({ what: 'look', task_id: id, title }) } : { href: page })}
      meta={
        <Row wrap gap={8}>
          {route === null ? null : <RouteMark route={route} />}
          {text_tier === null ? null : <TierMark tier={text_tier} />}
          <Text size="small" tone="dim">
            {metaOf(venue?.name, { minutes })}
          </Text>
        </Row>
      }
    >
      <Col gap={4}>
        {approval === null && reason !== '' ? <Text size="small">{reason}</Text> : null}
        {handoff === null ? null : (
          <Text size="small" tone="dim">
            {t('phoneToday.handoff.lapses', { at: format.time(handoff.lapses_at) })}
          </Text>
        )}
        {approval === null ? null : <WhyYes approval={approval} title={title} asks={asks} />}
        <Row wrap gap={8}>
          <Button
            label={t('phoneToday.act.remind')}
            name={t('phoneToday.act.remind_of', { title })}
            size="small"
            kind="ghost"
            icon="clock"
            anchor={`remind-${id}`}
            onPress={() => open({ what: 'remind', task_id: id, title })}
          />
          {page === null ? null : (
            <Button
              label={t('phoneToday.act.look')}
              name={t('phoneToday.act.look_of', { title })}
              size="small"
              kind="ghost"
              anchor={`look-${id}`}
              onPress={() => open({ what: 'look', task_id: id, title })}
            />
          )}
        </Row>
      </Col>
    </ListRow>
  );
}

const chips = {
  handoff: 'phoneToday.chip.handoff',
  question: 'phoneToday.chip.question',
  gate: 'phoneToday.chip.gate',
} as const;

/** What waits for a person and is no task: a request, a hand-off, a question, something only they can look at. */
function OtherRow({ other, products, asks, open, last }: Shared & { other: Other }) {
  const { t, format } = useWords();
  const pageOf = usePageOf();
  const metaOf = useMeta();
  const page = pageOf.ofOther(other, false);
  const product = productOf(products, other.product_id);
  const common = { top: true, last, ...dotOf(product) } as const;
  if (other.what === 'approval') {
    const { title, route, text_tier, venue, minutes, approval, task_id } = other;
    return (
      <ListRow
        {...common}
        anchor={`request-${approval.id}`}
        title={title}
        href={page ?? undefined}
        meta={
          <Row wrap gap={8}>
            {route === null ? null : <RouteMark route={route} />}
            {text_tier === null ? null : <TierMark tier={text_tier} />}
            <Text size="small" tone="dim">
              {metaOf(venue?.name, { minutes })}
            </Text>
          </Row>
        }
      >
        <Col gap={4}>
          <WhyYes approval={approval} title={title} asks={asks} />
          {task_id === null ? null : (
            <Row>
              <Button
                label={t('phoneToday.act.remind')}
                name={t('phoneToday.act.remind_of', { title })}
                size="small"
                kind="ghost"
                icon="clock"
                anchor={`remind-${task_id}`}
                onPress={() => open({ what: 'remind', task_id, title })}
              />
            </Row>
          )}
        </Col>
      </ListRow>
    );
  }
  const says =
    other.what === 'handoff'
      ? [other.handoff.detail, t('phoneToday.handoff.lapses', { at: format.time(other.handoff.lapses_at) })]
      : other.what === 'question'
        ? [
            other.went_on
              ? other.drafts.length === 0
                ? t('phoneToday.question.waits')
                : t('phoneToday.question.went_on', { count: other.drafts.length })
              : other.answer_by === null
                ? t('phoneToday.question.waits')
                : t('phoneToday.question.by', { at: format.dateTime(other.answer_by) }),
          ]
        : [other.gate.needs, t('phoneToday.gate.holds', { title: other.title })];
  const title = other.what === 'gate' ? other.gate.says : other.title;
  const key = other.what === 'handoff' ? other.handoff.id : other.what === 'gate' ? other.gate.id : other.id;
  return (
    <ListRow
      {...common}
      anchor={`${other.what}-${key}`}
      title={title}
      {...(page !== null
        ? { href: page }
        : other.what === 'gate'
          ? { onPress: () => open({ what: 'look', task_id: other.task_id, title: other.title }) }
          : {})}
      meta={
        <Row wrap gap={8}>
          <Chip state={other.what === 'handoff' ? 'magenta' : 'sea'}>{t(chips[other.what])}</Chip>
          <Text size="small" tone="dim">
            {metaOf({ minutes: other.minutes })}
          </Text>
        </Row>
      }
    >
      <Col gap={2}>
        {says.map((line) => (
          <Text key={line} size="small">
            {line}
          </Text>
        ))}
      </Col>
    </ListRow>
  );
}

type Decision = DataOf<'main', 'decision.list'>['items'][number];
const woulds = {
  accept: 'phoneToday.would.accept',
  apply: 'phoneToday.would.apply',
  release: 'phoneToday.would.release',
  write_without: 'phoneToday.would.write_without',
} as const;
/** Routes every `decision.list` record kind to its declared screen and parameters (chapter 18b section 6.0). */
function decisionPage(
  go: ReturnType<typeof useGo>,
  kind: Decision['record_kind'],
  id: string,
  productKey: string | undefined,
): string | null {
  switch (kind) {
    case 'plan_item':
      return productKey === undefined ? null : go.to('ProductPlan', { product: productKey, item: id });
    case 'campaign':
      return productKey === undefined ? null : go.to('Campaign', { product: productKey, campaign: id });
    case 'audience':
    case 'product_profile':
      return productKey === undefined ? null : go.to('ProductProfile', { product: productKey });
    case 'revision':
      return go.to('Revision', { revision: id });
    case 'org_lesson':
      return go.to('Lessons', { lesson: id });
    case 'prompt_set':
      return productKey === undefined ? null : go.to('AnswerPrompt', { product: productKey });
  }
}

/** What the platform decides by itself when the wait passes, and when. */
function DecisionRow({
  decision,
  products,
  last,
}: {
  decision: Decision;
  products: readonly Product[];
  last: boolean;
}) {
  const { t } = useWords();
  const go = useGo();
  const { id, title, product, record_kind, record_id, default_action: would, answer_by } = decision;
  const whole = productOf(products, product?.id ?? null);
  const page = decisionPage(go, record_kind, record_id, whole?.key);
  return (
    <ListRow
      anchor={`decision-${id}`}
      title={title}
      top
      last={last}
      {...dotOf(whole)}
      {...(page === null ? {} : { href: page })}
      meta={
        <Row>
          <Chip>{t('phoneToday.chip.decision')}</Chip>
        </Row>
      }
    >
      <DecisionWaits
        would={would === null || would === 'wait' ? null : t(woulds[would])}
        answer_by={answer_by}
      />
    </ListRow>
  );
}

function OneGroup({
  word,
  group,
  decisions,
  ...shared
}: Omit<Shared, 'last'> & { word: GroupWord; group: Group | undefined; decisions: readonly Decision[] }) {
  const { t, format } = useWords();
  const tasks = group?.tasks ?? [];
  const others = group?.others ?? [];
  const count = tasks.length + others.length + decisions.length;
  return (
    <Card
      title={t(titles[word])}
      level={2}
      body="flush"
      note={t(abouts[word])}
      actions={<Badge>{format.number(count)}</Badge>}
      anchor={`group-${word}`}
    >
      {count === 0 ? (
        <Empty>{t('phoneToday.group.none')}</Empty>
      ) : (
        <List label={t(titles[word])}>
          {tasks.map((task, index) => (
            <TaskRow key={task.id} task={task} last={index === count - 1} {...shared} />
          ))}
          {others.map((other, index) => (
            <OtherRow
              key={`${other.what} ${other.id}`}
              other={other}
              last={tasks.length + index === count - 1}
              {...shared}
            />
          ))}
          {decisions.map((decision, index) => (
            <DecisionRow
              key={decision.id}
              decision={decision}
              products={shared.products}
              last={tasks.length + others.length + index === count - 1}
            />
          ))}
        </List>
      )}
    </Card>
  );
}

export function Queue({ read, ...shared }: Omit<Shared, 'last'> & { read: Read<Data> }) {
  const { t } = useWords();
  const [{ group }, setParams] = useParams();
  const decisions = useReadPages(
    'decision.list',
    { state: 'waiting', limit: 50 },
    { events: ['decision.*', 'insight.*', 'plan_item.*', 'lesson.*'] },
  );
  useEveryPage(decisions);
  const waiting = decisions.items;
  return (
    <Stack gap={12}>
      <Segments
        label={t('phoneToday.group.show')}
        value={group ?? ''}
        onChange={(next) => setParams({ group: next === '' ? null : (next as GroupWord) })}
        options={[
          { value: '', label: t('phoneToday.group.all') },
          { value: 'approve', label: t('phoneToday.group.approve') },
          { value: 'by_hand', label: t('phoneToday.group.short_by_hand') },
          { value: 'unblock', label: t('phoneToday.group.short') },
        ]}
        anchor="groups"
      />
      <Reading read={read}>
        {({ groups }) => {
          const of = (word: GroupWord) => groups.find(({ key }) => key === groupOf[word]);
          const isNothing =
            decisions.state === 'ready' &&
            waiting.length === 0 &&
            groups.every(({ tasks, others }) => tasks.length === 0 && others.length === 0);
          if (isNothing)
            return (
              <Card>
                <Empty icon="check" anchor="nothing-yours">
                  {t('phoneToday.group.none_with')}
                </Empty>
              </Card>
            );
          const shown =
            group === null
              ? words.filter(
                  (word) => word === 'approve' || hasAny(of(word), word === 'unblock' ? waiting.length : 0),
                )
              : [group];
          return (
            <Stack gap={12}>
              {shown.map((word) => (
                <OneGroup
                  key={word}
                  word={word}
                  group={of(word)}
                  decisions={word === 'unblock' ? waiting : []}
                  {...shared}
                />
              ))}
              {group === null ? null : (
                <Row>
                  <Button
                    label={t('phoneToday.group.whole')}
                    size="small"
                    kind="ghost"
                    anchor="show-all"
                    onPress={() => setParams({ group: null })}
                  />
                </Row>
              )}
            </Stack>
          );
        }}
      </Reading>
      <ListReading read={decisions} empty={null}>
        {() => null}
      </ListReading>
    </Stack>
  );
}

const hasAny = (group: Group | undefined, more: number): boolean =>
  more > 0 || (group !== undefined && group.tasks.length + group.others.length > 0);
