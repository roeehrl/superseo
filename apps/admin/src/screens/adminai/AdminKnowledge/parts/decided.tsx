/** Decided proposals table with rollback modal (DANGER confirm). */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Empty, Field, Modal, Stack, Table, Tag, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { kindWords, type ProposalRow, proposalStateTone, proposalStateWords } from './types.ts';

const { useReadPages, useAct } = screenHooks('AdminKnowledge');

export function DecidedCard() {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [rolling, setRolling] = useState<ProposalRow | null>(null);
  const [reason, setReason] = useState('');

  const list = useReadPages(
    'review.list',
    { view: 'decided', limit: 20 },
    { events: ['proposal.approved', 'proposal.rejected', 'proposal.rolled_back', 'proposal.expired'] },
  );

  const rollback = useAct('review.rollback', {
    refresh: ['review.list', 'review.get', 'knowledge.list', 'knowledge.get'],
    onDone: () => {
      setRolling(null);
      setReason('');
    },
  });

  return (
    <Card title={t('adminKnowledge.decided.title')} level={3} body="flush" anchor="decided">
      <ListReading read={list} empty={<Empty icon="history">{t('adminKnowledge.decided.empty')}</Empty>}>
        {(rows) => (
          <Stack gap={8}>
            <Table
              label={t('adminKnowledge.decided.title')}
              rows={rows}
              keyOf={(row) => row.id}
              minWidth={720}
              columns={[
                {
                  key: 'title',
                  head: t('adminKnowledge.decided.col_title'),
                  share: 3,
                  cell: (row) => row.title,
                },
                {
                  key: 'kind',
                  head: t('adminKnowledge.decided.col_kind'),
                  share: 1,
                  cell: (row) => <Tag>{t(kindWords[row.kind])}</Tag>,
                  text: (row) => t(kindWords[row.kind]),
                },
                {
                  key: 'state',
                  head: t('adminKnowledge.decided.col_state'),
                  share: 1.2,
                  cell: (row) => (
                    <Chip state={proposalStateTone(row.state)}>{t(proposalStateWords[row.state])}</Chip>
                  ),
                  text: (row) => t(proposalStateWords[row.state]),
                },
                {
                  key: 'when',
                  head: t('adminKnowledge.decided.col_when'),
                  share: 1.5,
                  cell: (row) => (row.decided_at === null ? '—' : format.dateTime(row.decided_at)),
                },
                {
                  key: 'reason',
                  head: t('adminKnowledge.decided.col_reason'),
                  share: 2,
                  cell: (row) => row.rollback_reason ?? row.decision_reason ?? '—',
                },
                {
                  key: 'action',
                  head: t('adminKnowledge.decided.col_action'),
                  quiet: true,
                  share: 1,
                  cell: (row) =>
                    row.state === 'approved' ? (
                      <Button
                        label={t('adminKnowledge.decided.rollback')}
                        name={t('adminKnowledge.decided.rollback_one', { title: row.title })}
                        size="small"
                        onPress={() => {
                          setRolling(row);
                          setReason('');
                        }}
                      />
                    ) : (
                      <Text size="small" tone="faint">
                        —
                      </Text>
                    ),
                },
              ]}
            />
            {list.hasMore ? (
              <Button
                label={t('adminKnowledge.decided.show_more')}
                size="small"
                onPress={() => list.more()}
              />
            ) : null}
          </Stack>
        )}
      </ListReading>

      <Modal
        open={rolling !== null}
        title={t('adminKnowledge.decided.rollback_title')}
        closeLabel={words('answer.close')}
        onClose={() => setRolling(null)}
        anchor="proposal-rollback-modal"
      >
        {rolling === null ? null : (
          <Stack gap={12}>
            <Text size="small" weight={600}>
              {rolling.title}
            </Text>
            <Field label={t('adminKnowledge.decided.rollback_reason')}>
              <Textarea value={reason} onChange={setReason} anchor="proposal-rollback-reason" />
            </Field>
            <ActButton
              act={rollback}
              input={{ proposal_id: rolling.id, reason: reason.trim() }}
              label={t('adminKnowledge.decided.rollback_submit')}
              kind="danger"
              anchor="proposal-rollback-submit"
              reason={reason.trim().length < 3 ? t('adminKnowledge.decided.rollback_reason') : undefined}
              done={t('adminKnowledge.decided.rollback_done')}
            />
          </Stack>
        )}
      </Modal>
    </Card>
  );
}
