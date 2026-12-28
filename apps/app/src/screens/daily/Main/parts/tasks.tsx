/** The queue: what would move faster with the person, in its three groups. None of them stops the rest. */
import { designPhrases } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark, UrgencyMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  Link,
  List,
  ListRow,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import type { Asked } from './ask.tsx';
import { Because, OtherRow } from './others.tsx';
import {
  type Calendar,
  type Queue as Data,
  type Group,
  type Handoff,
  refresh,
  separator,
  type Task,
  usePageOf,
  useStartOf,
} from './today.ts';

const { useRead, useAct, useGo, useParams } = screenHooks('Main');

export interface QueueProps {
  readonly read: Read<Data>;
  readonly calendar: Read<Calendar>;
  readonly handoffs: readonly Handoff[];
  readonly products: readonly Product[];
  readonly product: Product | undefined;
  readonly ask: (asked: Asked) => void;
}

/** What a person needs to do it by their own hand: the words it answers, the rules, the steps and what follows. */
function More({ task_id }: { task_id: string }) {
  const { t } = useWords();
  const { platform } = useEngine();
  const read = useRead('task.get', { task_id }, { events: ['task.*'] });
  return (
    <Reading read={read}>
      {({ note, place, steps, after, gates }) => (
        <Stack gap={12} anchor={`more-${task_id}`}>
          {read.state !== 'ready'
            ? null
            : read.outside.map((text, index) => (
                <Outside key={`${text.source}-${text.read_at}-${index}`} text={text} />
              ))}
          {note === null ? null : <Text size="small">{note}</Text>}
          {place === null || place.rules.length === 0 ? null : (
            <List label={t('main.more.rules')}>
              {place.rules.map(({ text }, index) => (
                <ListRow key={text} title={text} last={index === place.rules.length - 1} />
              ))}
            </List>
          )}
          {place === null ? null : (
            <Stack gap={2}>
              <Text size="small">{t('main.more.works', { what: place.works_there })}</Text>
              <Text size="small">{t('main.more.removed', { what: place.gets_removed })}</Text>
              {place.disclosure.maker === null ? null : (
                <Text size="small">{t('main.more.disclose', { how: place.disclosure.maker })}</Text>
              )}
            </Stack>
          )}
          {steps.length === 0 ? null : (
            <List label={t('main.more.steps')}>
              {steps.map(({ says, url }, index) => (
                <ListRow
                  key={says}
                  title={says}
                  last={index === steps.length - 1}
                  trail={
                    url === null ? undefined : (
                      <Button
                        label={t('main.act.open')}
                        name={t('main.act.open_step', { step: says })}
                        size="small"
                        icon="open"
                        onPress={() => platform.outside.open(url)}
                      />
                    )
                  }
                />
              ))}
            </List>
          )}
          {gates.map(({ id, says, needs }) => (
            <Text key={id} size="small" tone="watch">
              {t('main.more.gate', { gate: says, needs })}
            </Text>
          ))}
          {after.length === 0 ? null : (
            <Stack gap={2}>
              <Text size="small" weight={600}>
                {t('main.more.after')}
              </Text>
              {after.map((one) => (
                <Text key={one} size="small" tone="dim">
                  {one}
                </Text>
              ))}
            </Stack>
          )}
        </Stack>
      )}
    </Reading>
  );
}

function Pace({ task }: { task: Task }) {
  const { t, format } = useWords();
  const { pace_left: pace, venue } = task;
  if (pace === null) return null;
  const isFull = pace.account_today === 0 || pace.account_this_week === 0 || pace.place?.left === 0;
  return (
    <Text size="small" tone={isFull ? 'watch' : 'dim'}>
      {[
        ...(isFull ? [t('main.pace.full')] : []),
        t('main.pace.account', {
          today: format.number(pace.account_today),
          week: format.number(pace.account_this_week),
        }),
        ...(pace.place === null
          ? []
          : [
              t('main.pace.place', {
                room: format.number(pace.place.left),
                of: format.number(pace.place.of),
                days: format.number(pace.place.days),
                place: venue?.name ?? '',
              }),
            ]),
      ].join(separator)}
    </Text>
  );
}

function TaskRow({
  task,
  group,
  products,
  ask,
  last,
}: {
  task: Task;
  group: Group['key'];
  products: readonly Product[];
  ask: QueueProps['ask'];
  last: boolean;
}) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const go = useGo();
  const pageOf = usePageOf();
  const [isOpen, setOpen] = useState(false);
  const { id, title, reason, route, text_tier, minutes, venue, product_id, url, approval, handoff } = task;
  const page = pageOf(task, false);
  const named = { title };
  const isByHand = group === 'post_by_hand';
  const isBrief = task.draft_kind === 'brief' && approval === null;
  const open = (what: Extract<Asked, { task: Task }>['what']) => () => ask({ what, task });
  const small = { size: 'small' } as const;
  return (
    <ListRow
      anchor={`task-${id}`}
      title={title}
      last={last}
      meta={
        <Row wrap gap={8}>
          {approval !== null || handoff !== null ? <UrgencyMark urgency="needs_you" /> : null}
          {route === null ? null : <RouteMark route={route} />}
          {text_tier === null ? null : <TierMark tier={text_tier} />}
          <Text size="small" tone="dim">
            {[
              products.find((one) => one.id === product_id)?.name,
              venue?.name,
              ...(minutes === 0 ? [] : [t('main.task.minutes', { count: minutes })]),
              ...(task.window_ends_at === null
                ? []
                : [t('main.task.window', { at: format.dateTime(task.window_ends_at) })]),
            ]
              .filter((one) => one !== undefined)
              .join(separator)}
          </Text>
        </Row>
      }
    >
      <Stack gap={8}>
        <Text size="small">{reason}</Text>
        {task.points.length === 0 ? null : (
          <Stack gap={2}>
            <Text size="small" weight={600}>
              {t('main.task.points')}
            </Text>
            {task.points.map((point) => (
              <Text key={point} size="small">
                {point}
              </Text>
            ))}
          </Stack>
        )}
        {handoff === null ? null : (
          <Stack gap={2}>
            <Text size="small">{handoff.detail}</Text>
            <Text size="small" tone="dim">
              {t('main.handoff.lapses', { at: format.time(handoff.lapses_at) })}
            </Text>
          </Stack>
        )}
        {approval === null ? null : <Because why={approval.waits_because} />}
        {approval?.second_reader_reason == null ? null : (
          <Text size="small" tone="dim">
            {approval.second_reader_reason}
          </Text>
        )}
        {isByHand ? <Pace task={task} /> : null}
        <Row wrap gap={8}>
          {handoff === null ? null : (
            <Button
              {...small}
              kind="ink"
              label={t('main.act.take_over')}
              name={t('main.act.take_over_one', named)}
              href={go.to('BrowserSession', { session: handoff.session_id })}
              anchor={`take-over-${id}`}
            />
          )}
          {approval === null ? null : (
            <Button
              {...small}
              kind="ink"
              label={t('main.act.review')}
              name={t('main.act.review_one', named)}
              href={page ?? undefined}
              anchor={`review-${id}`}
            />
          )}
          {url === null ? null : (
            <Button
              {...small}
              icon="open"
              label={t(isByHand ? 'main.act.open_thread' : 'main.act.open')}
              name={t(isByHand ? 'main.act.open_thread_one' : 'main.act.open_one', named)}
              onPress={() => platform.outside.open(url)}
              anchor={`thread-${id}`}
            />
          )}
          {approval !== null || page === null ? null : (
            <Button
              {...small}
              icon={isBrief ? 'doc' : 'edit'}
              label={t(isBrief ? 'main.act.brief' : isByHand ? 'main.act.write' : 'main.act.review')}
              name={t(
                isBrief ? 'main.act.brief_one' : isByHand ? 'main.act.write_one' : 'main.act.review_one',
                named,
              )}
              href={page}
              anchor={`write-${id}`}
            />
          )}
          {isByHand ? (
            <Button
              {...small}
              icon="check"
              label={t('main.act.posted')}
              name={t('main.act.posted_one', named)}
              onPress={open('posted')}
              anchor={`posted-${id}`}
            />
          ) : null}
          {group === 'unblock' && handoff === null ? (
            <Button
              {...small}
              icon="check"
              label={t('main.act.done')}
              name={t('main.act.done_one', named)}
              onPress={open('done')}
              anchor={`done-${id}`}
            />
          ) : null}
          <Button
            {...small}
            kind="ghost"
            label={t('main.act.skip')}
            name={t('main.act.skip_one', named)}
            onPress={open('skip')}
            anchor={`skip-${id}`}
          />
          <Button
            {...small}
            kind="ghost"
            icon="clock"
            label={t('main.act.remind')}
            name={t('main.act.remind_one', named)}
            onPress={open('remind')}
            anchor={`remind-${id}`}
          />
          <Button
            {...small}
            kind="ghost"
            label={t(isOpen ? 'main.act.less' : 'main.act.more')}
            name={t(isOpen ? 'main.act.less_one' : 'main.act.more_one', named)}
            expanded={isOpen}
            onPress={() => setOpen(!isOpen)}
            anchor={`expand-${id}`}
          />
        </Row>
        {isOpen ? (
          <Stack gap={12}>
            <More task_id={id} />
            <Row wrap gap={8}>
              <Button
                {...small}
                label={t('main.act.change')}
                name={t('main.act.change_one', named)}
                onPress={open('change')}
                anchor={`change-${id}`}
              />
              <Button
                {...small}
                kind="ghost"
                label={t('main.act.cancel')}
                name={t('main.act.cancel_one', named)}
                onPress={open('cancel')}
                anchor={`cancel-${id}`}
              />
            </Row>
          </Stack>
        ) : null}
      </Stack>
    </ListRow>
  );
}

/** By-hand tasks whose window passed. They blocked nothing, and one can be taken up again. */
function NotPosted({ calendar }: { calendar: Read<Calendar> }) {
  const { t } = useWords();
  const act = useAct('task.reopen', { refresh: [...refresh] });
  if (calendar.state !== 'ready') return null;
  const past = calendar.data.days.flatMap(({ tasks }) => tasks.filter(({ state }) => state === 'not_posted'));
  if (past.length === 0) return null;
  return (
    <List label={t('main.not_posted.title')}>
      {past.map(({ id, title, venue }, index) => (
        <ListRow
          key={id}
          anchor={`not-posted-${id}`}
          title={title}
          meta={[t('main.not_posted.about'), venue?.name].filter((one) => one !== undefined).join(separator)}
          trail={
            <ActButton
              act={act}
              input={{ task_id: id }}
              label={t('main.act.reopen')}
              name={t('main.act.reopen_one', { title })}
              size="small"
              kind="ghost"
              anchor={`reopen-${id}`}
            />
          }
          last={index === past.length - 1}
        />
      ))}
    </List>
  );
}

const inAddress = {
  approve: 'approve',
  post_by_hand: 'by_hand',
  unblock: 'unblock',
} as const satisfies Record<Group['key'], string>;
const abouts = {
  approve: 'main.group.approve',
  post_by_hand: 'main.group.post_by_hand',
  unblock: 'main.group.unblock',
} as const satisfies Record<Group['key'], string>;
const nothings = {
  approve: 'main.group.none_approve',
  post_by_hand: 'main.group.none_post_by_hand',
  unblock: 'main.group.none_unblock',
} as const satisfies Record<Group['key'], string>;

export function Queue({ read, calendar, handoffs, products, product, ask }: QueueProps) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const startOf = useStartOf();
  const [{ group: chosen }, setParams] = useParams();
  const again = useAct('queue.refresh', { refresh: ['queue.get'] });
  const phrases = designPhrases(locale);
  const names = {
    approve: t('main.group.name_approve'),
    post_by_hand: phrases.postByHand,
    unblock: phrases.wouldMoveFaster,
  } as const satisfies Record<Group['key'], string>;
  const asked = again.now.state === 'ok' ? again.now.data : null;
  return (
    <Stack gap={16} anchor="queue">
      <Reading read={read}>
        {({ groups }) => {
          const countOf = ({ tasks, others }: Group) => tasks.length + others.length;
          const total = groups.reduce((sum, one) => sum + countOf(one), 0);
          const shown = groups.filter(({ key }) => chosen === null || inAddress[key] === chosen);
          const start = startOf(shown);
          return (
            <Stack gap={16}>
              <Card
                title={t(total === 0 ? 'main.queue.empty_title' : 'main.queue.title')}
                level={2}
                anchor="queue-head"
              >
                <Stack gap={12}>
                  <Text tone="dim">{t(total === 0 ? 'main.queue.empty' : 'main.queue.about')}</Text>
                  <Row wrap gap={8}>
                    <Segments
                      label={t('main.queue.groups')}
                      value={chosen ?? ''}
                      onChange={(next) => setParams({ group: next === '' ? null : next })}
                      options={[
                        { value: '', label: t('main.queue.all', { count: total }) },
                        ...groups.map((one) => ({
                          value: inAddress[one.key],
                          label: t('main.queue.group', {
                            name: names[one.key],
                            count: countOf(one),
                          }),
                        })),
                      ]}
                      anchor="groups"
                    />
                    {start === null ? null : (
                      <Button
                        label={t('main.act.start')}
                        kind="ink"
                        iconEnd="arrow"
                        href={start}
                        anchor="start-queue"
                      />
                    )}
                    <ActButton
                      act={again}
                      input={product === undefined ? {} : { product_id: product.id }}
                      label={t('main.act.again')}
                      icon="refresh"
                      kind="ghost"
                      anchor="prepare-again"
                      elsewhere
                    />
                    <Button
                      label={t('main.act.add')}
                      icon="plus"
                      kind="ghost"
                      disabled={products.length === 0}
                      onPress={() => ask({ what: 'add' })}
                      anchor="add-task"
                    />
                  </Row>
                  <ActAnswer
                    act={again}
                    label={t('main.act.again')}
                    done={
                      asked === null
                        ? undefined
                        : asked.products.length === 0
                          ? t('main.done.nobody_prepares')
                          : t('main.done.prepares', {
                              products: format.list(asked.products.map(({ name }) => name)),
                            })
                    }
                  />
                  {(asked?.left_out ?? []).map(({ id, name, why }) => (
                    <Text key={id} size="small" tone="dim">
                      {t('main.done.left_out', { product: name, why })}
                    </Text>
                  ))}
                </Stack>
              </Card>
              {shown.map((group) => {
                const { key, optional, tasks, others } = group;
                const count = countOf(group);
                return (
                  <Card
                    key={key}
                    title={names[key]}
                    level={2}
                    body="flush"
                    edge={key === 'approve' && count > 0 ? 'magenta' : 'line'}
                    anchor={`queue-${key}`}
                    actions={
                      <Row gap={8}>
                        {optional ? <Chip>{t('main.group.optional')}</Chip> : null}
                        <Badge>{format.number(count)}</Badge>
                      </Row>
                    }
                    footer={
                      key === 'approve' ? (
                        <Link href={go.to('Approvals', {})}>{t('main.group.all_approvals')}</Link>
                      ) : (
                        <Text size="small" tone="dim">
                          {t(abouts[key])}
                        </Text>
                      )
                    }
                  >
                    {count === 0 ? <Empty>{t(nothings[key])}</Empty> : null}
                    {count === 0 ? null : (
                      <List label={names[key]}>
                        {tasks.map((task, index) => (
                          <TaskRow
                            key={task.id}
                            task={task}
                            group={key}
                            products={products}
                            ask={ask}
                            last={others.length === 0 && index === tasks.length - 1}
                          />
                        ))}
                        {others.map((other, index) => (
                          <OtherRow
                            key={other.id}
                            other={other}
                            handoffs={handoffs}
                            products={products}
                            ask={ask}
                            last={index === others.length - 1}
                          />
                        ))}
                      </List>
                    )}
                    {key === 'post_by_hand' ? <NotPosted calendar={calendar} /> : null}
                  </Card>
                );
              })}
            </Stack>
          );
        }}
      </Reading>
    </Stack>
  );
}
