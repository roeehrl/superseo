/** What follows a yes, what follows no answer, and what happened since it was asked. */
import { Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName } from '@superseo/screens/records';
import { Card, Chip, Link, Note, Row, Stack, Text, Timeline } from '@superseo/ui';
import type { Request } from './request.ts';

const { useRead, useGo } = screenHooks('ApprovalDetail');

export function AfterYes({ request }: { request: Request }) {
  const { t, format } = useWords();
  const { after_yes: after, if_nobody: nobody } = request;
  if (after === null && nobody === null) return null;
  return (
    <Card title={t('approvalDetail.next.title')}>
      <Stack gap={12}>
        <Timeline
          label={t('approvalDetail.next.title')}
          items={[
            ...(after === null
              ? []
              : [
                  {
                    key: 'leaves',
                    when: format.dateTime(after.leaves_at),
                    title: t('approvalDetail.next.leaves'),
                    detail: t('approvalDetail.next.leaves_about'),
                  },
                ]),
            ...(nobody === null
              ? []
              : [
                  {
                    key: 'nobody',
                    when: format.dateTime(nobody.at),
                    title: t('approvalDetail.next.nobody'),
                    detail: nobody.says,
                  },
                ]),
          ]}
        />
        {after === null || after.paused === null ? null : (
          <Note state="watch" icon="pause" title={after.paused} anchor="paused">
            <Text size="small">{t('approvalDetail.leaves.waits')}</Text>
          </Note>
        )}
      </Stack>
    </Card>
  );
}

const keptMs = 14 * 86_400_000;

type Event = DataOf<'main', 'event.list'>['events'][number];

/** The events that say something to who reads the request. The others are on the page already. */
const told = {
  'approval.requested': 'approvalDetail.since.requested',
  'approval.approved': 'approvalDetail.since.approved',
  'approval.sent_back': 'approvalDetail.since.sent_back',
  'approval.cancelled': 'approvalDetail.since.cancelled',
  'approval.expired': 'approvalDetail.since.expired',
  'approval.used': 'approvalDetail.since.used',
  'approval.void': 'approvalDetail.since.void',
  'draft.version_saved': 'approvalDetail.since.version',
  'draft.flagged': 'approvalDetail.since.flagged',
  'draft.check_overridden': 'approvalDetail.since.overridden',
  'draft.stale': 'approvalDetail.since.stale',
  'draft.discarded': 'approvalDetail.since.discarded',
  'task.held': 'approvalDetail.since.held',
  'task.returned': 'approvalDetail.since.returned',
  'task.due': 'approvalDetail.since.due',
} as const satisfies Readonly<Record<string, string>>;
type Told = keyof typeof told;
const isTold = (name: string): name is Told => Object.hasOwn(told, name);

/** The version after the one that is bound: who made it, and whether it passed. */
function NewerVersion({ request, draft_id }: { request: Request; draft_id: string }) {
  const { t } = useWords();
  const go = useGo();
  const { newer_version: newer } = request;
  const read = useRead('draft.get', newer === null ? null : { draft_id }, {
    events: ['draft.*'],
  });
  if (newer === null) return null;
  return (
    <Note
      state="watch"
      icon="edit"
      title={t('approvalDetail.since.newer', { version: newer.version, bound: request.draft_version ?? 0 })}
      anchor="newer-version"
    >
      <Stack gap={8}>
        <Text size="small">{t('approvalDetail.since.stays')}</Text>
        <Reading read={read}>
          {({ versions }) => {
            const version = versions.find(({ id }) => id === newer.id);
            return version === undefined ? null : (
              <Row wrap gap={8}>
                {version.author === null ? null : (
                  <ActorName actor={version.author} isAgent={version.author_kind === 'platform_agent'} />
                )}
                <Chip state={version.check_state === 'passed' ? 'fair' : 'watch'}>
                  {t(checked[version.check_state])}
                </Chip>
              </Row>
            );
          }}
        </Reading>
        <Link size="small" href={go.to('Draft', { draft: draft_id, version: String(newer.version) })}>
          {t('approvalDetail.since.open')}
        </Link>
      </Stack>
    </Note>
  );
}

const checked = {
  checking: 'approvalDetail.since.checking',
  passed: 'approvalDetail.since.passed',
  flagged: 'approvalDetail.since.was_flagged',
  not_run: 'approvalDetail.since.not_run',
} as const satisfies Record<DataOf<'main', 'draft.get'>['versions'][number]['check_state'], string>;

export function SinceAsked({ request }: { request: Request }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const { id, draft_id, task_id, newer_version } = request;
  // The events are kept for 14 days. What was asked since then has all of its own.
  const isOlder = clock.now().getTime() - new Date(request.asked.at).getTime() > keptMs;
  const read = useRead(
    'event.list',
    {
      after: 0,
      limit: 200,
      names: Object.keys(told) as Told[],
      records: [
        { kind: 'approval', id },
        ...(draft_id === null ? [] : [{ kind: 'draft', id: draft_id }]),
        ...(task_id === null ? [] : [{ kind: 'task', id: task_id }]),
      ],
    },
    { events: ['approval.*', 'draft.*', 'task.*'] },
  );
  const isSince = ({ at }: Event) => at >= request.asked.at;
  return (
    <Card title={t('approvalDetail.since.title')} anchor="changes">
      <Stack gap={12}>
        {draft_id === null ? null : <NewerVersion request={request} draft_id={draft_id} />}
        <Reading read={read}>
          {({ events, missed, more }) => {
            const items = events
              .filter(isSince)
              .flatMap(({ number, at, name }) =>
                isTold(name)
                  ? [{ key: String(number), when: format.dateTime(at), title: t(told[name]) }]
                  : [],
              );
            return (
              <Stack gap={8}>
                {items.length === 0 ? (
                  newer_version === null ? (
                    <Text tone="dim">{t('approvalDetail.since.nothing')}</Text>
                  ) : null
                ) : (
                  <Timeline label={t('approvalDetail.since.title')} items={items} />
                )}
                {more || (missed && isOlder) ? (
                  <Text size="small" tone="faint">
                    {t(more ? 'approvalDetail.since.more' : 'approvalDetail.since.kept')}
                  </Text>
                ) : null}
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
