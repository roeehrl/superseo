/** A proposed revision: `/revisions/:revision`. Chapter 18a §12.4, §14 row 39. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { RecordLink } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  Cols,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  Row,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { AnswerCard, ChecksCard, EffectAndRiskCards, ThreadCard } from './parts/aside.tsx';
import { DiffCard } from './parts/diff.tsx';
import { ProposeRevisionModal } from './parts/propose.tsx';
import { QueueImpactCard } from './parts/queue.tsx';

const { useRead, useParams, useGo } = screenHooks('Revision');

const rungWords = {
  Counted: 'revision.rung.Counted',
  Direction: 'revision.rung.Direction',
  Holds: 'revision.rung.Holds',
} as const;

const rungChipState = {
  Counted: 'plain',
  Direction: 'watch',
  Holds: 'fair',
} as const;

const originWords = {
  platform: 'revision.reasoning.origin.platform',
  person: 'revision.reasoning.origin.person',
  coding_agent: 'revision.reasoning.origin.coding_agent',
} as const;

function RevisionScreen() {
  const { t, format } = useWords();
  const [{ revision: revisionId }] = useParams();
  const go = useGo();
  const [proposeOpen, setProposeOpen] = useState(false);
  const [told, setTold] = useState<string | null>(null);

  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const read = useRead(
    'revision.get',
    { revision_id: revisionId },
    { events: ['revision.*', 'campaign.*', 'decision.*'] },
  );

  const firstInsightId = read.state === 'ready' ? (read.data.insight_ids[0] ?? null) : null;
  const insightRead = useRead(
    'insight.get',
    firstInsightId === null ? null : { insight_id: firstInsightId },
    { events: ['insight.*'] },
  );

  if (read.state === 'refused' && read.refusal.reason === 'not_found') {
    return (
      <Stack gap={16}>
        <PageHead title={t('revision.not_found')} />
        <Note
          state="foul"
          title={t('revision.not_found')}
          actions={<Button label={t('revision.back_to_insights')} href={go.to('Insights', {})} />}
        />
      </Stack>
    );
  }

  return (
    <Reading read={read}>
      {(rev) => {
        const product = products.find((p) => p.id === rev.product_id);
        const totalDiff = rev.changes.added + rev.changes.removed + rev.changes.changed;
        const sub = rev.discards_campaign
          ? t('revision.sub_discards')
          : rev.defaulted_at !== null
            ? t('revision.sub_decided', { at: format.dateTime(rev.defaulted_at) })
            : rev.state === 'proposed' &&
                rev.default_action !== null &&
                rev.default_action !== 'wait' &&
                rev.answer_by !== null
              ? t('revision.sub_default', { at: format.dateTime(rev.answer_by) })
              : t('revision.sub');

        return (
          <Stack gap={24}>
            <PageHead
              eyebrow={t('revision.eyebrow', { campaign: rev.campaign.name })}
              title={rev.subject}
              sub={sub}
              actions={
                <Row wrap gap={8}>
                  {firstInsightId === null ? null : (
                    <Button
                      label={t('revision.open_insight')}
                      icon="bulb"
                      href={go.to('Insights', { insight: firstInsightId })}
                    />
                  )}
                  {product === undefined ? null : (
                    <Button
                      label={t('revision.open_campaign')}
                      icon="megaphone"
                      href={go.to('Campaign', { product: product.key, campaign: rev.campaign.id })}
                    />
                  )}
                  {product === undefined ? null : (
                    <Button
                      label={t('revision.open_profile')}
                      kind="ghost"
                      href={go.to('ProductProfile', { product: product.key })}
                    />
                  )}
                  <Button
                    label={t('revision.propose_alternative')}
                    kind="ghost"
                    onPress={() => setProposeOpen(true)}
                    anchor="propose-alternative"
                  />
                </Row>
              }
            />

            <Announce>
              {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
            </Announce>

            <Cols min={200} gap={12}>
              <Card level={2} title={t('revision.kpi.tasks')}>
                <Stack gap={4}>
                  <Text size="large" weight={600}>
                    {t('revision.kpi.tasks_value', {
                      removed: format.number(rev.queue.removed.length),
                      added: format.number(rev.queue.added.length),
                    })}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('revision.kpi.tasks_moved', { count: rev.queue.moved.length })}
                  </Text>
                </Stack>
              </Card>
              <Card level={2} title={t('revision.kpi.minutes')}>
                <Stack gap={4}>
                  <Text size="large" weight={600}>
                    {t('revision.kpi.minutes_value', { minutes: format.number(rev.queue.minutes) })}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('revision.kpi.minutes_note')}
                  </Text>
                </Stack>
              </Card>
              <Card level={2} title={t('revision.kpi.changes')}>
                <Stack gap={4}>
                  <Text size="large" weight={600}>
                    {t('revision.kpi.changes_value', { total: format.number(totalDiff) })}
                  </Text>
                  <Text size="small" tone="dim">
                    {t('revision.kpi.changes_note', {
                      added: format.number(rev.changes.added),
                      removed: format.number(rev.changes.removed),
                      changed: format.number(rev.changes.changed),
                    })}
                  </Text>
                </Stack>
              </Card>
              <Card level={2} title={t('revision.kpi.window')}>
                <Text size="large" weight={600}>
                  {rev.reading === null
                    ? t('revision.kpi.window_none')
                    : t('revision.kpi.window_value', {
                        from: format.day(rev.reading.block_start),
                        to: format.day(rev.reading.block_end),
                      })}
                </Text>
              </Card>
            </Cols>

            <MainAside
              aside={
                <Stack gap={16}>
                  <AnswerCard revision={rev} onDone={setTold} />
                  <EffectAndRiskCards revision={rev} />
                  <ChecksCard checks={rev.checks} />
                  <ThreadCard threadId={rev.thread_id} />
                </Stack>
              }
            >
              <Stack gap={16}>
                <Card
                  level={2}
                  title={t('revision.reasoning.title')}
                  note={t(originWords[rev.origin])}
                  anchor="reasoning"
                >
                  <Stack gap={12}>
                    <Text size="body" tone={rev.reasoning === '' ? 'dim' : 'ink'}>
                      {rev.reasoning === '' ? t('revision.reasoning.empty') : rev.reasoning}
                    </Text>
                    {rev.insights.length === 0 ? (
                      insightRead.state === 'ready' ? (
                        <Note
                          state="plain"
                          icon="bulb"
                          title={t('revision.reasoning.from_insight')}
                          actions={
                            <RecordLink kind="insights" id={insightRead.data.id}>
                              {t('revision.reasoning.read_it')}
                            </RecordLink>
                          }
                        >
                          {insightRead.data.sentence}
                        </Note>
                      ) : null
                    ) : (
                      <List label={t('revision.reasoning.from_insight')}>
                        {rev.insights.map((ins) => {
                          const live =
                            ins.id === firstInsightId && insightRead.state === 'ready'
                              ? insightRead.data
                              : ins;
                          return (
                            <ListRow
                              key={ins.id}
                              title={live.sentence}
                              trail={
                                live.rung === null ? (
                                  <Chip state="plain">{t('revision.confidence.fact')}</Chip>
                                ) : (
                                  <Chip state={rungChipState[live.rung]}>{t(rungWords[live.rung])}</Chip>
                                )
                              }
                            >
                              <RecordLink kind="insights" id={ins.id}>
                                {t('revision.reasoning.read_it')}
                              </RecordLink>
                            </ListRow>
                          );
                        })}
                      </List>
                    )}
                  </Stack>
                </Card>

                <DiffCard diff={rev.diff} />
                <QueueImpactCard queue={rev.queue} />
              </Stack>
            </MainAside>

            <ProposeRevisionModal
              open={proposeOpen}
              revision={rev}
              onClose={() => setProposeOpen(false)}
              onDone={setTold}
            />
          </Stack>
        );
      }}
    </Reading>
  );
}

export default defineScreen('Revision', {
  Component: RevisionScreen,
  title: (t) => t('screen.Revision'),
});
