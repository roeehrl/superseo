/** Recording card (timeline, gaps, replay) and Operator action log table. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  type Column,
  Empty,
  List,
  ListRow,
  Row,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import {
  type ActionRow,
  actionByWords,
  actionWhatWords,
  gapWords,
  outcomeColor,
  outcomeWords,
  reasonWords,
  type SessionFull,
} from './shared.ts';

const { useRead, useGo, useParams } = screenHooks('BrowserSession');

export function RecordingCard({ session }: { session: SessionFull }) {
  const { t, format } = useWords();
  const { colors } = useTheme();
  const { platform } = useEngine();
  const [, setParams] = useParams();
  const [requested, setRequested] = useState(false);
  const recordingRef = session.recording;
  const read = useRead(
    'browser.recording_get',
    requested && recordingRef !== null ? { recording_id: recordingRef.id } : null,
    { events: ['session.*', 'handoff.*'] },
  );

  return (
    <Card
      title={t('browserSession.recording.title')}
      level={2}
      actions={
        recordingRef !== null ? (
          <Button
            label={t('browserSession.recording.replay')}
            size="small"
            icon="play"
            anchor="replay-recording"
            onPress={() => setRequested(true)}
          />
        ) : undefined
      }
    >
      {recordingRef === null ? (
        <Empty icon="eye">{t('browserSession.recording.empty')}</Empty>
      ) : !requested ? (
        <Stack gap={8}>
          <Stack gap={6}>
            <View
              style={{
                flexDirection: 'row',
                height: 14,
                borderRadius: 4,
                overflow: 'hidden',
                backgroundColor: colors.wash,
              }}
            >
              <View style={{ flex: 3, backgroundColor: colors.sea }} />
              {session.handoff !== null ? (
                <View style={{ flex: 1, backgroundColor: colors.magenta }} />
              ) : null}
              {session.gaps.length > 0 ? <View style={{ flex: 0.4, backgroundColor: colors.line2 }} /> : null}
            </View>
            <Row justify="spread" wrap gap={8}>
              <Text size="tiny" face="mono" tone="faint">
                {session.running_at === null ? '—' : format.time(session.running_at)}
              </Text>
              <Row wrap gap={12}>
                <Row gap={4} align="center">
                  <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.sea }} />
                  <Text size="tiny" tone="dim">
                    {t('browserSession.hands.agent')}
                  </Text>
                </Row>
                {session.handoff !== null ? (
                  <Row gap={4} align="center">
                    <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.magenta }} />
                    <Text size="tiny" tone="dim">
                      {t('browserSession.recording.holds')}
                    </Text>
                  </Row>
                ) : null}
              </Row>
              <Text size="tiny" face="mono" tone="faint">
                {session.ended_at !== null
                  ? format.time(session.ended_at)
                  : session.handoff !== null
                    ? format.time(session.handoff.lapses_at)
                    : '—'}
              </Text>
            </Row>
            {recordingRef.kept_until !== null ? (
              <Text size="tiny" tone="faint">
                {format.day(recordingRef.kept_until)}
              </Text>
            ) : null}
          </Stack>
          {session.gaps.length === 0 ? null : (
            <Col gap={4}>
              <Text size="small" weight={600}>
                {t('browserSession.recording.gaps')}
              </Text>
              {session.gaps.map((gap) => (
                <Text key={`${gap.from}-${gap.why}`} size="small" tone="dim">
                  {`${format.time(gap.from)} — ${t(gapWords[gap.why])}`}
                </Text>
              ))}
            </Col>
          )}
        </Stack>
      ) : (
        <Reading read={read}>
          {(recording) => (
            <Stack gap={12}>
              {!recording.is_kept ? (
                <Text size="small" tone="dim">
                  {t('browserSession.recording.not_kept')}
                </Text>
              ) : recording.link !== null ? (
                <Button
                  label={t('browserSession.recording.open_film')}
                  kind="ink"
                  iconEnd="open"
                  onPress={() => void platform.outside.open(recording.link ?? '')}
                />
              ) : (
                <Text size="small" tone="dim">
                  {t('browserSession.recording.runner_only')}
                </Text>
              )}
              {recording.holds.length === 0 ? null : (
                <Col gap={4}>
                  <Text size="small" weight={600}>
                    {t('browserSession.recording.holds')}
                  </Text>
                  <List label={t('browserSession.recording.holds')}>
                    {recording.holds.map((hold, index) => (
                      <ListRow
                        key={hold.handoff_id}
                        title={t(reasonWords[hold.reason])}
                        last={index === recording.holds.length - 1}
                        meta={
                          <Text size="small" tone="dim">
                            {`${format.time(hold.from)}${hold.until === null ? '' : ` – ${format.time(hold.until)}`}`}
                          </Text>
                        }
                      />
                    ))}
                  </List>
                </Col>
              )}
              {recording.frames.length === 0 ? null : (
                <Row wrap gap={8}>
                  {recording.frames.map((frame) => (
                    <Button
                      key={frame.frame}
                      label={t('browserSession.recording.at', {
                        offset: `${Math.round(frame.offset_ms / 1000)}s`,
                      })}
                      size="small"
                      kind="ghost"
                      onPress={() => setParams({ at: String(frame.offset_ms), step: String(frame.n) })}
                    />
                  ))}
                </Row>
              )}
            </Stack>
          )}
        </Reading>
      )}
    </Card>
  );
}

export function StepsCard({ session }: { session: SessionFull }) {
  const { t, format } = useWords();
  const go = useGo();
  const [params, setParams] = useParams();
  const columns: readonly Column<ActionRow>[] = [
    {
      key: 'n',
      head: t('browserSession.steps.col.n'),
      numeric: true,
      share: 0.4,
      cell: (row) => format.number(row.n),
    },
    {
      key: 'at',
      head: t('browserSession.steps.col.at'),
      share: 0.7,
      cell: (row) => format.time(row.at),
    },
    {
      key: 'by',
      head: t('browserSession.steps.col.by'),
      share: 0.7,
      cell: (row) => t(actionByWords[row.by]),
    },
    {
      key: 'what',
      head: t('browserSession.steps.col.what'),
      share: 2.6,
      text: (row) => t(actionWhatWords[row.what]),
      cell: (row) => (
        <Col gap={2}>
          <Text weight={600}>{t(actionWhatWords[row.what])}</Text>
          {row.address === null ? null : (
            <Text size="tiny" tone="faint" lines={1}>
              {row.address}
            </Text>
          )}
          {row.reason === null ? null : (
            <Text size="tiny" tone="dim">
              {row.reason}
            </Text>
          )}
        </Col>
      ),
    },
    {
      key: 'outcome',
      head: t('browserSession.steps.col.outcome'),
      share: 0.8,
      cell: (row) => <Chip state={outcomeColor[row.outcome]}>{t(outcomeWords[row.outcome])}</Chip>,
    },
    {
      key: 'cost',
      head: t('browserSession.steps.col.cost'),
      numeric: true,
      share: 0.7,
      cell: (row) => format.money(row.cost_micros),
    },
  ];
  return (
    <Card
      title={t('browserSession.steps.title')}
      note={t('browserSession.steps.summary', {
        count: session.step_count,
        cost: format.money(session.cost_micros),
      })}
      level={2}
      body="flush"
      actions={
        session.run_id === null ? undefined : (
          <Button
            label={t('browserSession.steps.trace')}
            size="small"
            kind="ghost"
            href={go.to('RunDetail', { run: session.run_id })}
          />
        )
      }
    >
      <Table
        label={t('browserSession.steps.title')}
        columns={columns}
        rows={session.actions}
        keyOf={(row) => String(row.n)}
        anchorOf={(row) => `step-${row.n}`}
        selected={params.step ?? undefined}
        onOpen={(row) => setParams({ step: String(row.n) })}
        minWidth={860}
        empty={<Empty icon="eye">{t('browserSession.steps.empty')}</Empty>}
      />
    </Card>
  );
}
