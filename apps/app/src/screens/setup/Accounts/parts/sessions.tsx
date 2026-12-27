/** Browser sessions table (with URL filter + quick inspect) and recordings table (with replay + delete). */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  type Column,
  Empty,
  Facts,
  Link,
  List,
  ListRow,
  Modal,
  Row,
  Segments,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import {
  accountRefresh,
  actionOutcomeWords,
  actionWhatWords,
  type BrowserSessionRow,
  placeLabel,
  type RecordingRow,
  recordingStateWords,
  sessionColor,
  sessionFilterWords,
  waitsForWords,
} from './shared.ts';

const { useRead, useAct, useGo, useParams } = screenHooks('Accounts');

type Filter = 'all' | 'needs_you' | 'running' | 'finished' | 'stopped';
const filters = ['all', 'needs_you', 'running', 'finished', 'stopped'] as const satisfies readonly Filter[];

function SessionInspectModal({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();
  const go = useGo();
  useHold('dialog', true);
  const read = useRead(
    'browser.session_get',
    { session_id: sessionId },
    { events: ['session.*', 'handoff.*', 'browser.code_entered'] },
  );
  return (
    <Modal
      open
      title={t('accounts.sessions.inspect_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="session-inspect-modal"
    >
      <Reading read={read}>
        {(detail) => (
          <Stack gap={12}>
            <Facts
              items={[
                { key: 'goal', term: t('accounts.sessions.col.goal'), value: detail.goal },
                {
                  key: 'state',
                  term: t('accounts.sessions.col.state'),
                  value: (
                    <Chip state={sessionColor[detail.state]}>
                      {stateWord(locale, 'browser_sessions', detail.state)}
                    </Chip>
                  ),
                },
                {
                  key: 'place',
                  term: t('accounts.sessions.col.place'),
                  value: placeLabel(
                    detail.place,
                    detail.runner,
                    t('accounts.place.cloud'),
                    t('accounts.place.runner'),
                  ),
                },
                {
                  key: 'steps',
                  term: t('accounts.sessions.col.steps'),
                  value: format.number(detail.step_count),
                },
              ]}
            />
            <Link href={go.to('BrowserSession', { session: detail.id })}>{t('accounts.sessions.open')}</Link>
          </Stack>
        )}
      </Reading>
    </Modal>
  );
}

export function SessionsCard({
  sessions,
  filter,
}: {
  sessions: ReadPages<DataOf<'main', 'browser.session_list'>>;
  filter: Filter;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const [, setParams] = useParams();
  const [inspectId, setInspectId] = useState<string | null>(null);
  const columns: readonly Column<BrowserSessionRow>[] = [
    {
      key: 'goal',
      head: t('accounts.sessions.col.goal'),
      share: 1.8,
      text: (one) => one.goal,
      cell: (one) => (
        <Col gap={2}>
          <Text weight={600}>{one.goal}</Text>
          {one.task === null ? null : (
            <Text size="tiny" tone="faint">
              {one.task.title}
            </Text>
          )}
        </Col>
      ),
    },
    {
      key: 'account',
      head: t('accounts.sessions.col.account'),
      share: 1,
      cell: (one) => <Text size="small">{one.account?.handle ?? '—'}</Text>,
    },
    {
      key: 'place',
      head: t('accounts.sessions.col.place'),
      share: 1,
      cell: (one) => (
        <Col gap={2}>
          <Text size="small">
            {placeLabel(one.place, one.runner, t('accounts.place.cloud'), t('accounts.place.runner')) || '—'}
          </Text>
          {one.place === 'cloud' && one.runner_offline_since !== null ? (
            <Text size="tiny" tone="watch">
              {t('accounts.sessions.runner_offline', { at: format.dateTime(one.runner_offline_since) })}
            </Text>
          ) : null}
        </Col>
      ),
    },
    {
      key: 'state',
      head: t('accounts.sessions.col.state'),
      share: 1.1,
      cell: (one) => (
        <Col gap={2} align="start">
          <Chip state={sessionColor[one.state]}>{stateWord(locale, 'browser_sessions', one.state)}</Chip>
          {one.waits_for === null ? null : (
            <Text size="tiny" tone="faint">
              {t('accounts.sessions.waits_for', { what: t(waitsForWords[one.waits_for]) })}
            </Text>
          )}
          {one.needs_fresh_sign_in ? (
            <Text size="tiny" tone="watch">
              {t('accounts.sessions.needs_sign_in')}
            </Text>
          ) : null}
        </Col>
      ),
    },
    {
      key: 'steps',
      head: t('accounts.sessions.col.steps'),
      numeric: true,
      share: 0.6,
      cell: (one) => format.number(one.step_count),
    },
    {
      key: 'open',
      head: t('accounts.sessions.col.open'),
      quiet: true,
      share: 1.2,
      cell: (one) => (
        <Row wrap gap={8}>
          <Button
            label={t('accounts.sessions.inspect')}
            name={t('accounts.sessions.inspect_one', { name: one.goal })}
            size="small"
            kind="ghost"
            anchor={`inspect-session-${one.id}`}
            onPress={() => setInspectId(one.id)}
          />
          <Button
            label={t('accounts.sessions.open')}
            name={t('accounts.sessions.open_one', { name: one.goal })}
            size="small"
            href={go.to('BrowserSession', { session: one.id })}
          />
        </Row>
      ),
    },
  ];
  return (
    <Card
      title={t('accounts.sessions.title')}
      level={3}
      body="flush"
      actions={
        <Segments<Filter>
          label={t('accounts.sessions.filter')}
          value={filter}
          onChange={(next) => setParams({ sessions: next === 'all' ? null : next })}
          options={filters.map((value) => ({ value, label: t(sessionFilterWords[value]) }))}
        />
      }
    >
      <ListReading
        read={sessions}
        empty={
          <Empty icon="eye">
            {t(filter === 'all' ? 'accounts.sessions.empty' : 'accounts.sessions.empty_filtered')}
          </Empty>
        }
      >
        {(items) => (
          <Table
            label={t('accounts.sessions.title')}
            columns={columns}
            rows={items}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `session-${id}`}
            minWidth={860}
          />
        )}
      </ListReading>
      {inspectId === null ? null : (
        <SessionInspectModal sessionId={inspectId} onClose={() => setInspectId(null)} />
      )}
    </Card>
  );
}

function ReplayModal({ recordingId, onClose }: { recordingId: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { words, platform } = useEngine();
  const go = useGo();
  useHold('dialog', true);
  const read = useRead(
    'browser.recording_get',
    { recording_id: recordingId },
    { events: ['session.*', 'handoff.*'] },
  );
  return (
    <Modal
      open
      title={t('accounts.recordings.replay_title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="recording-replay-modal"
    >
      <Reading read={read}>
        {(detail) => (
          <Stack gap={12}>
            {!detail.is_kept ? (
              <Text size="small" tone="dim">
                {t('accounts.recordings.replay_gone')}
              </Text>
            ) : detail.link !== null ? (
              <Button
                label={t('accounts.recordings.replay_open_link')}
                kind="ink"
                iconEnd="open"
                onPress={() => void platform.outside.open(detail.link ?? '')}
              />
            ) : (
              <Row wrap gap={8}>
                <Text size="small" tone="dim">
                  {t('accounts.recordings.replay_runner')}
                </Text>
                <Link href={go.to('BrowserSession', { session: detail.session_id })}>
                  {t('accounts.sessions.open')}
                </Link>
              </Row>
            )}
            <Text weight={600}>{t('accounts.recordings.replay_steps')}</Text>
            <List label={t('accounts.recordings.replay_steps')}>
              {detail.actions.map((action, index) => (
                <ListRow
                  key={`${action.n}-${action.at}`}
                  title={`${action.n}. ${t(actionWhatWords[action.what])}`}
                  last={index === detail.actions.length - 1}
                  meta={
                    <Text size="small" tone="dim">
                      {`${format.time(action.at)} · ${t(actionOutcomeWords[action.outcome])}`}
                    </Text>
                  }
                />
              ))}
            </List>
          </Stack>
        )}
      </Reading>
    </Modal>
  );
}

export function RecordingsCard({
  recordings,
}: {
  recordings: ReadPages<DataOf<'main', 'browser.recording_list'>>;
}) {
  const { t, format } = useWords();
  const [replayId, setReplayId] = useState<string | null>(null);
  const remove = useAct('browser.recording_delete', {
    refresh: ['browser.recording_list', ...accountRefresh],
  });
  const columns: readonly Column<RecordingRow>[] = [
    {
      key: 'goal',
      head: t('accounts.recordings.col.goal'),
      share: 1.8,
      text: (one) => one.goal,
      cell: (one) => (
        <Col gap={2}>
          <Text weight={600}>{one.goal}</Text>
          <Text size="tiny" tone="faint">
            {format.dateTime(one.started_at)}
          </Text>
        </Col>
      ),
    },
    {
      key: 'place',
      head: t('accounts.recordings.col.place'),
      share: 0.9,
      cell: (one) => (
        <Text size="small">
          {placeLabel(one.place, one.runner, t('accounts.place.cloud'), t('accounts.place.runner'))}
        </Text>
      ),
    },
    {
      key: 'state',
      head: t('accounts.recordings.col.state'),
      share: 0.9,
      cell: (one) => <Chip state={one.is_kept ? 'fair' : 'plain'}>{t(recordingStateWords[one.state])}</Chip>,
    },
    {
      key: 'kept',
      head: t('accounts.recordings.col.kept'),
      share: 1,
      cell: (one) => (
        <Text size="small" tone={one.is_kept ? 'ink' : 'faint'}>
          {!one.is_kept
            ? t('accounts.recordings.not_kept')
            : one.kept_until === null
              ? '—'
              : format.date(one.kept_until)}
        </Text>
      ),
    },
    {
      key: 'actions',
      head: t('accounts.recordings.col.actions'),
      quiet: true,
      share: 1.3,
      cell: (one) => (
        <Row wrap gap={8}>
          <Button
            label={t('accounts.recordings.watch')}
            name={t('accounts.recordings.watch_one', { name: one.goal })}
            size="small"
            anchor={`replay-recording-${one.id}`}
            onPress={() => setReplayId(one.id)}
          />
          {one.is_kept ? (
            <ActButton
              act={remove}
              input={{ recording_id: one.id }}
              label={t('accounts.recordings.delete')}
              name={t('accounts.recordings.delete_one', { name: one.goal })}
              size="small"
              kind="danger"
              elsewhere
              anchor={`delete-recording-${one.id}`}
            />
          ) : null}
        </Row>
      ),
    },
  ];
  return (
    <Card title={t('accounts.recordings.title')} level={3} body="flush">
      <ActAnswer
        act={remove}
        label={t('accounts.recordings.delete')}
        done={t('accounts.recordings.deleted')}
      />
      <ListReading read={recordings} empty={<Empty icon="eye">{t('accounts.recordings.empty')}</Empty>}>
        {(items) => (
          <Table
            label={t('accounts.recordings.title')}
            columns={columns}
            rows={items}
            keyOf={({ id }) => id}
            minWidth={780}
          />
        )}
      </ListReading>
      {replayId === null ? null : <ReplayModal recordingId={replayId} onClose={() => setReplayId(null)} />}
    </Card>
  );
}
