/** The structure, the rules, the time and the reason for no draft: what the rulebook and the brief say of the place. */
import { isHidden, LevelPlaceholder, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, RouteMark, TierMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Cols,
  Facts,
  Icon,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Panel,
  Row,
  Stack,
  Strong,
  Text,
  useTheme,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import type { ReactNode } from 'react';
import { type Draft, noonOf, type Points, type Task, type Venue, type Version } from './brief.ts';

const { useRead, useGo } = screenHooks('Brief');

/** That it is the person's own post, and where an admin may switch on posting as them. Chapter 28 section 3. */
export function Optional({ venue }: { venue: Venue | null }) {
  const { t } = useWords();
  const go = useGo();
  return (
    <Note title={t('brief.optional.title')} icon="info" anchor="optional">
      <Stack gap={4}>
        <Text>{t('brief.optional.about')}</Text>
        {venue === null || venue.autopost === null ? null : (
          <>
            <Text>{t('brief.optional.autopost')}</Text>
            <Link href={go.to('VenueDetail', { venue: venue.id })}>
              {t('brief.optional.rules', { venue: venue.name })}
            </Link>
          </>
        )}
      </Stack>
    </Note>
  );
}

function KnowledgeSource({ itemId }: { itemId: string }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead('knowledge.get', { knowledge_item_id: itemId }, { events: ['knowledge.*'] });
  return (
    <Reading read={read}>
      {(item) => {
        const sourcesText =
          isHidden(item.sources) || item.sources.length === 0
            ? null
            : item.sources.map((src) => src.publisher || src.url).join(', ');
        const verifiedText =
          isHidden(item.last_verified_at) || item.last_verified_at === null
            ? null
            : t('brief.structure.knowledge_verified', { day: format.date(item.last_verified_at) });
        const detailLine = [
          ...(sourcesText === null ? [] : [t('brief.structure.knowledge_source', { sources: sourcesText })]),
          ...(verifiedText === null ? [] : [verifiedText]),
        ].join(' · ');
        return (
          <Stack gap={6} anchor="structure-knowledge">
            <Strong>{t('brief.structure.knowledge_heading')}</Strong>
            {isHidden(item.title) ? (
              <LevelPlaceholder hidden={item.title} height={24} />
            ) : (
              <Text weight={600}>{item.title}</Text>
            )}
            {isHidden(item.summary) ? (
              <LevelPlaceholder hidden={item.summary} />
            ) : item.summary === '' ? null : (
              <Text size="small" tone="dim">
                {item.summary}
              </Text>
            )}
            {isHidden(item.sources) ? <LevelPlaceholder hidden={item.sources} height={24} /> : null}
            {isHidden(item.last_verified_at) ? (
              <LevelPlaceholder hidden={item.last_verified_at} height={24} />
            ) : null}
            {detailLine === '' ? null : (
              <Text size="small" tone="faint">
                {detailLine}
              </Text>
            )}
            <Row>
              <Link size="small" href={go.to('Knowledge', { item: itemId })}>
                {t('brief.structure.knowledge_link')}
              </Link>
            </Row>
          </Stack>
        );
      }}
    </Reading>
  );
}

export function Structure({
  points,
  read,
  knowledgeItemId,
  isFirst,
}: {
  points: Points;
  read: Read<Venue>;
  knowledgeItemId: string | null;
  /** No card stands over it. */
  isFirst: boolean;
}) {
  const { t, format } = useWords();
  const { structure } = points;
  return (
    <Card
      title={t('brief.structure.title')}
      level={isFirst ? 2 : 3}
      note={t('brief.structure.note')}
      anchor="structure"
    >
      <Cols min={240} gap={16}>
        {structure.length === 0 ? (
          <Text>{t('brief.structure.none')}</Text>
        ) : (
          <List label={t('brief.structure.title')}>
            {structure.map((point, at) => (
              <ListRow
                key={point}
                top
                title={point}
                last={at === structure.length - 1}
                lead={
                  <Mono size="tiny" tone="faint">
                    {String(at + 1)}
                  </Mono>
                }
              />
            ))}
          </List>
        )}
        <Reading read={read}>
          {(venue) => (
            <Panel look="well" gap={8}>
              <Facts
                termWidth={104}
                items={[
                  ...(venue.title_form === null
                    ? []
                    : [{ key: 'title', term: t('brief.structure.form'), value: venue.title_form }]),
                  { key: 'works', term: t('brief.structure.works'), value: venue.works_there },
                ]}
              />
              {venue.links_max === null ? null : (
                <Text size="small">{t('brief.structure.links', { count: venue.links_max })}</Text>
              )}
              <Text size="small" tone="faint">
                {venue.verification.last_verified_at === null
                  ? t('brief.structure.source_new', { venue: venue.name })
                  : t('brief.structure.source', {
                      venue: venue.name,
                      day: format.date(venue.verification.last_verified_at),
                    })}
              </Text>
            </Panel>
          )}
        </Reading>
      </Cols>
      {knowledgeItemId === null ? null : <KnowledgeSource itemId={knowledgeItemId} />}
    </Card>
  );
}

function Rule({ children, source }: { children: string; source?: ReactNode }) {
  return (
    <Row align="start" gap={8}>
      <Icon name="x" size={14} tone="foul" />
      <Stack gap={0} grow>
        <Text size="control">{children}</Text>
        {source}
      </Stack>
    </Row>
  );
}

/** What the place forbids, and what the Drafter saw of it for this post. */
export function WhatNotToDo({ points, read }: { points: Points; read: Read<Venue> }) {
  const { t } = useWords();
  const askedFor = (disclosure: Venue['disclosure_maker']): string | null =>
    disclosure === null
      ? null
      : (disclosure.how ?? t(disclosure.required ? 'brief.rules.required' : 'brief.rules.not_required'));
  return (
    <Card title={t('brief.rules.title')} anchor="rules">
      {points.do_not.map((one) => (
        <Rule key={one}>{one}</Rule>
      ))}
      <Reading read={read}>
        {({ rules, gets_removed, disclosure_maker, disclosure_ai }) => (
          <Stack gap={12}>
            {rules.length === 0 && points.do_not.length === 0 ? (
              <Text>{t('brief.rules.none')}</Text>
            ) : (
              rules.map(({ text, source_url }) => (
                <Rule
                  key={text}
                  source={
                    source_url === null ? null : (
                      <Link href={source_url} size="small">
                        {t('brief.rules.source')}
                      </Link>
                    )
                  }
                >
                  {text}
                </Rule>
              ))
            )}
            {[
              [t('brief.rules.removed'), gets_removed] as const,
              [t('brief.rules.disclose'), askedFor(disclosure_maker)] as const,
              [t('brief.rules.ai'), askedFor(disclosure_ai)] as const,
            ].map(([term, says]) =>
              says === null || says === '' ? null : (
                <Stack key={term} gap={0}>
                  <Strong>{term}</Strong>
                  <Text size="control">{says}</Text>
                </Stack>
              ),
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

/** The slot, and that the calendar holds it. */
function Slot({ task }: { task: Task }) {
  const { t, format } = useWords();
  const go = useGo();
  const { due_date, due_time, product_id, window_ends_at } = task;
  const read = useRead(
    'queue.calendar',
    { product_id, from: due_date, to: due_date },
    { events: ['task.*', 'plan_item.*'] },
  );
  const day = format.day(noonOf(due_date));
  return (
    <Stack gap={8}>
      <Facts
        termWidth={104}
        items={[
          {
            key: 'slot',
            term: t('brief.when.slot'),
            value: due_time === null ? day : t('brief.when.day_at', { day, time: due_time }),
          },
          ...(window_ends_at === null
            ? []
            : [{ key: 'window', term: t('brief.when.window'), value: format.dateTime(window_ends_at) }]),
        ]}
      />
      <Reading read={read}>
        {({ days }) => {
          const tasks = days.flatMap((one) => one.tasks);
          const others = tasks.filter(({ id }) => id !== task.id).length;
          return (
            <Stack gap={4}>
              <Text size="control">
                {t(others < tasks.length ? 'brief.when.held' : 'brief.when.not_held')}
              </Text>
              <Text size="small" tone="dim">
                {others === 0 ? t('brief.when.alone') : t('brief.when.others', { count: others })}
              </Text>
            </Stack>
          );
        }}
      </Reading>
      <Row>
        <Link href={go.to('Calendar', { from: due_date })}>{t('brief.when.calendar')}</Link>
      </Row>
    </Stack>
  );
}

export function WhenToPost({ points, task }: { points: Points; task: Task | null }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const isShowHn =
    /show\s+hn/i.test(points.timing ?? '') ||
    /show\s+hn/i.test(points.structure.join(' ')) ||
    /show\s+hn/i.test(task?.title ?? '');
  return (
    <Card title={t('brief.when.title')} anchor="window">
      <Text>{points.timing ?? t('brief.when.none')}</Text>
      {isShowHn ? (
        <Stack gap={8} anchor="show-hn-odds">
          <Text size="small" weight={600}>
            {t('brief.when.hn_title')}
          </Text>
          <Chart
            label={t('brief.when.hn_label')}
            form={width === 'phone' ? 'words' : 'drawing'}
            series={[
              {
                id: 'show-hn-odds',
                label: t('brief.when.hn_series'),
                kind: 'bar',
                tone: 'ours',
                values: [
                  { x: 0, y: null },
                  { x: 1, y: null },
                  { x: 2, y: 0.8 },
                  { x: 3, y: null },
                  { x: 4, y: null },
                  { x: 5, y: 2.2 },
                  { x: 6, y: null },
                  { x: 7, y: null },
                ],
              },
            ]}
            x={{
              format: (value) => {
                const start = Math.round(value) * 3;
                return `${String(start).padStart(2, '0')}–${String(start + 3).padStart(2, '0')}`;
              },
            }}
            y={{ format: (value) => `${format.number(value, { maximumFractionDigits: 1 })}%`, max: 3 }}
            words={{ at: t('brief.when.hn_hour'), gap: t('brief.when.hn_gap') }}
            none={{ says: t('brief.when.hn_gap'), why: t('brief.when.hn_none_why') }}
            survey={{ from: [{ source: t('brief.when.hn_source') }] }}
            height={140}
            anchor="show-hn-odds-chart"
          />
          <Text size="tiny" tone="faint">
            {t('brief.when.hn_note')}
          </Text>
        </Stack>
      ) : null}
      {task === null ? <Text tone="dim">{t('brief.when.no_day')}</Text> : <Slot task={task} />}
    </Card>
  );
}

export function WhyNoDraft({
  draft,
  version,
  points,
  read,
}: {
  draft: Draft;
  version: Version | null;
  points: Points;
  read: Read<Venue>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const run = version?.run_id ?? null;
  return (
    <Card
      title={t('brief.why.title')}
      actions={
        <Button
          label={t('brief.why.entry')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('VenueDetail', { venue: draft.venue_id })}
        />
      }
      footer={
        run === null ? undefined : (
          <Button
            label={t('brief.why.work')}
            icon="pulse"
            size="small"
            kind="ghost"
            href={go.to('RunDetail', { run })}
          />
        )
      }
    >
      <Reading read={read}>
        {(venue) => (
          <Stack gap={12}>
            <Facts
              termWidth={96}
              items={[
                { key: 'venue', term: t('brief.why.venue'), value: venue.name },
                {
                  key: 'route',
                  term: t('brief.why.route'),
                  value: (
                    <Row>{venue.post_route === 'none' ? null : <RouteMark route={venue.post_route} />}</Row>
                  ),
                },
                {
                  key: 'tier',
                  term: t('brief.why.tier'),
                  value: (
                    <Stack gap={4}>
                      <Row>
                        <TierMark tier={venue.text_tier} />
                      </Row>
                      <Text size="control">{venue.tier_reason}</Text>
                    </Stack>
                  ),
                },
                ...(points.why === null
                  ? []
                  : [{ key: 'why', term: t('brief.why.brief'), value: points.why }]),
                ...(version === null || version.author === null
                  ? []
                  : [
                      {
                        key: 'by',
                        term: t('brief.why.by'),
                        value: (
                          <ActorName
                            actor={version.author}
                            isAgent={version.author_kind === 'platform_agent'}
                          />
                        ),
                      },
                    ]),
              ]}
            />
            {venue.verification.last_verified_at === null ? null : (
              <Text size="small" tone="faint">
                {t('brief.why.verified', { day: format.date(venue.verification.last_verified_at) })}
              </Text>
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
