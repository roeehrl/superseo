/** 2. What would have left under this scope in the last 28 days, and what will leave in the next 14, by day. */
import { Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Cols, List, ListRow, Note, SectionHead, Stack, Text, useTheme } from '@superseo/ui';
import { Chart, type Series } from '@superseo/ui/charts';
import { momentOf } from '../../StandingApprovals/parts/terms.tsx';
import type { Detail } from './detail.ts';
import { useSome } from './some.tsx';

const { useRead, useGo } = screenHooks('StandingApprovalDetail');

type Preview = DataOf<'main', 'standing.preview'>;
const at = (day: string) => new Date(momentOf(day)).getTime();

function Days({
  label,
  series,
  none,
  source,
}: {
  label: string;
  series: readonly Series[];
  none: { says: string; why: string };
  source: string;
}) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { clock } = useEngine();
  return (
    <Chart
      label={label}
      // This screen is not drawn for a phone: there the sentence stands alone (18a section 8.11).
      form={width === 'phone' ? 'words' : 'drawing'}
      series={series}
      x={{ format: (value) => format.day(new Date(value).toISOString()) }}
      y={{ format: (value) => format.number(value), whole: true }}
      words={{
        at: t('standingApprovalDetail.preview.day'),
        gap: t('standingApprovalDetail.preview.gap'),
      }}
      none={none}
      survey={{ from: [{ source, date: format.day(clock.now().toISOString()) }] }}
      height={160}
    />
  );
}

function Past({ past }: { past: Preview['past'] }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const go = useGo();
  const { shown, more } = useSome(past.items, 4);
  const isEmpty = past.items.length === 0;
  const values = {
    count: past.would_have_left,
    waited: format.number(past.would_have_waited),
    from: format.day(past.from),
    to: format.day(past.to),
  };
  const says =
    past.would_have_left === 0
      ? t('standingApprovalDetail.preview.past_says_none', values)
      : t('standingApprovalDetail.preview.past_says', values);
  return (
    <Card title={t('standingApprovalDetail.preview.past')} body="flush">
      <Stack gap={12} pad={16}>
        {width === 'phone' ? null : <Text>{says}</Text>}
        <Days
          label={says}
          source={t('standingApprovalDetail.preview.source_past')}
          none={{
            says: t('standingApprovalDetail.preview.none_past'),
            why: t('standingApprovalDetail.preview.none_past_why'),
          }}
          series={[
            {
              id: 'left',
              label: t('standingApprovalDetail.preview.left'),
              kind: 'bar',
              tone: 'agent',
              values: past.days.map(({ date, left }) => ({ x: at(date), y: isEmpty ? null : left })),
            },
            {
              id: 'waited',
              label: t('standingApprovalDetail.preview.waited'),
              kind: 'bar',
              tone: 'ours',
              values: past.days.map(({ date, waited }) => ({ x: at(date), y: isEmpty ? null : waited })),
            },
          ]}
        />
      </Stack>
      {isEmpty ? null : (
        <List label={t('standingApprovalDetail.preview.items_past')}>
          {shown.map((item, place) => (
            <ListRow
              key={item.approval_id}
              title={item.title}
              href={go.to('ApprovalDetail', { approval: item.approval_id })}
              anchor={`past-${item.approval_id}`}
              last={place === shown.length - 1}
              top
              meta={
                <Text size="small" tone="dim">
                  {item.leaves_at === null
                    ? [
                        t('standingApprovalDetail.preview.waits'),
                        ...(item.says === null ? [] : [item.says]),
                      ].join(': ')
                    : t('standingApprovalDetail.preview.leaves_at', { at: format.dateTime(item.leaves_at) })}
                </Text>
              }
            />
          ))}
        </List>
      )}
      {more}
    </Card>
  );
}

function Next({ next }: { next: Preview['next'] }) {
  const { t, format } = useWords();
  const { width } = useTheme();
  const { shown, more } = useSome(next.items, 4);
  const isEmpty = next.items.length === 0 && next.would_leave === 0;
  const says = t('standingApprovalDetail.preview.next_says', {
    count: next.would_leave,
    from: format.day(next.from),
    to: format.day(next.to),
  });
  return (
    <Card title={t('standingApprovalDetail.preview.next')} body="flush">
      <Stack gap={12} pad={16}>
        {width === 'phone' ? null : <Text>{says}</Text>}
        <Days
          label={says}
          source={t('standingApprovalDetail.preview.source_next')}
          none={{
            says: t('standingApprovalDetail.preview.none_next'),
            why: t('standingApprovalDetail.preview.none_next_why'),
          }}
          series={[
            {
              id: 'leave',
              label: t('standingApprovalDetail.preview.leave'),
              kind: 'bar',
              tone: 'agent',
              values: next.days.map(({ date, leave }) => ({ x: at(date), y: isEmpty ? null : leave })),
            },
          ]}
        />
        {next.later === 0 ? null : (
          <Text>{t('standingApprovalDetail.preview.later', { count: next.later })}</Text>
        )}
      </Stack>
      {next.items.length === 0 ? null : (
        <List label={t('standingApprovalDetail.preview.items_next')}>
          {shown.map((item, place) => (
            <ListRow
              key={`${item.task_id} ${item.approval_id} ${item.leaves_on} ${item.title}`}
              title={item.title}
              last={place === shown.length - 1}
              meta={
                <Text size="small" tone="dim">
                  {[
                    t('standingApprovalDetail.preview.leaves_on', {
                      day: format.day(item.leaves_on),
                    }),
                    ...(item.approval_id === null ? [] : [t('standingApprovalDetail.preview.released')]),
                  ].join(' · ')}
                </Text>
              }
            />
          ))}
        </List>
      )}
      {more}
    </Card>
  );
}

/** The one reading of the page that a Viewer may not have, and that also says how many examples are missing. */
export function usePreview(detail: Detail) {
  const whyNot = useWhyNot('standing.preview');
  const read = useRead('standing.preview', whyNot === null ? { standing_approval_id: detail.id } : null, {
    events: ['standing.*', 'approval.*', 'task.*', 'draft.*'],
  });
  return { read, whyNot };
}

export function Previewed({ preview }: { preview: ReturnType<typeof usePreview> }) {
  const { t } = useWords();
  const { read, whyNot } = preview;
  return (
    <Stack gap={12} anchor="preview" label={t('standingApprovalDetail.preview.title')}>
      <SectionHead title={t('standingApprovalDetail.preview.title')} index="02" />
      {whyNot !== null && read.state === 'idle' ? (
        <Note title={whyNot} anchor="preview-needs">
          {t('standingApprovalDetail.preview.needs')}
        </Note>
      ) : (
        <Reading read={read}>
          {({ past, next }) => (
            <Cols min={340}>
              <Past past={past} />
              <Next next={next} />
            </Cols>
          )}
        </Reading>
      )}
    </Stack>
  );
}
