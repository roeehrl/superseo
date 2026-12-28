/** Version history timeline and rollback modal for AdminInstructions. */
import { ActButton } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Field, Modal, Note, Row, Stack, Text, Textarea, Timeline } from '@superseo/ui';
import { useState } from 'react';
import {
  type InstructionLayer,
  instructionStateWords,
  type PlaybookEntry,
  playbookStateWords,
  stateTone,
} from './types.ts';

const { useAct, useParams } = screenHooks('AdminInstructions');

export function VersionsCard({
  kind,
  layer,
  playbook,
  selectedVersion,
}: {
  kind: 'layer' | 'playbook';
  layer?: InstructionLayer;
  playbook?: PlaybookEntry;
  selectedVersion: number | null;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const role = useRole();
  const [, setParams] = useParams();
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [rollbackReason, setRollbackReason] = useState('');
  const [rolledBackTo, setRolledBackTo] = useState<number | null>(null);

  useHold('dialog', rollbackOpen);
  useHold('dirty', rollbackOpen && rollbackReason.trim().length > 0);

  const rollbackLayer = useAct('instruction.rollback', {
    refresh: ['instruction.list', 'instruction.get'],
    onDone: (res) => {
      setRolledBackTo(res.version.version);
      setRollbackOpen(false);
      setRollbackReason('');
    },
  });
  const rollbackPlaybook = useAct('playbook.rollback', {
    refresh: ['playbook.list', 'playbook.get'],
    onDone: (res) => {
      setRolledBackTo(res.version.version);
      setRollbackOpen(false);
      setRollbackReason('');
    },
  });

  const isOwner = role === 'owner';
  const isLockedLayer = kind === 'layer' && layer?.locked === true;

  const versions =
    kind === 'layer'
      ? (layer?.versions ?? []).map((v) => ({
          version: v.version,
          state: v.state,
          stateLabel: t(instructionStateWords[v.state]),
          note: v.note,
          savedBy: v.saved_by,
          createdAt: v.created_at,
          canRollback:
            v.state === 'current' &&
            layer?.versions.some((o) => o.live_at !== null && o.version !== v.version) === true,
        }))
      : (playbook?.versions ?? []).map((v) => ({
          version: v.version,
          state: v.state,
          stateLabel: t(playbookStateWords[v.state]),
          note: v.note,
          savedBy: v.saved_by,
          createdAt: v.created_at,
          canRollback: v.rolls_back_to !== null,
        }));

  const hasRollbackTarget = versions.some((v) => v.canRollback);

  return (
    <Card
      title={t('adminInstructions.versions.title')}
      note={t('adminInstructions.versions.note')}
      level={3}
      actions={
        <Button
          label={t('adminInstructions.versions.rollback_open')}
          size="small"
          anchor="rollback-open"
          disabled={!hasRollbackTarget || (isLockedLayer && !isOwner)}
          reason={
            isLockedLayer && !isOwner
              ? t('adminInstructions.assembly.locked_badge')
              : !hasRollbackTarget
                ? t('adminInstructions.versions.rollback_unavailable')
                : undefined
          }
          onPress={() => setRollbackOpen(true)}
        />
      }
    >
      <Stack gap={12}>
        {rolledBackTo === null ? null : (
          <Note
            state="fair"
            told
            anchor="rollback-done-banner"
            title={t('adminInstructions.versions.rollback_done', { version: rolledBackTo })}
          />
        )}

        {versions.length === 0 ? (
          <Text size="small" tone="faint">
            {t('adminInstructions.versions.empty')}
          </Text>
        ) : (
          <Timeline
            label={t('adminInstructions.versions.title')}
            items={versions.map((v) => {
              const tone = stateTone(v.state);
              const common = {
                key: String(v.version),
                when: `${format.date(v.createdAt)} · ${v.savedBy === null ? t('adminInstructions.versions.seeded') : t('adminInstructions.versions.by', { name: v.savedBy })}`,
                title: `v${v.version}`,
                detail: (
                  <Stack gap={4}>
                    <Text size="small" tone="dim">
                      {v.note}
                    </Text>
                    <Row gap={8}>
                      <Button
                        label={t('adminInstructions.versions.open', { version: v.version })}
                        size="small"
                        kind={selectedVersion === v.version ? 'ink' : 'ghost'}
                        onPress={() => setParams({ version: v.version })}
                      />
                      {selectedVersion === v.version ? <Chip state="plain">{v.stateLabel}</Chip> : null}
                    </Row>
                  </Stack>
                ),
              };
              return tone === 'plain' ? common : { ...common, state: tone, stateLabel: v.stateLabel };
            })}
          />
        )}
      </Stack>

      <Modal
        open={rollbackOpen}
        title={t('adminInstructions.versions.rollback_title')}
        closeLabel={words('answer.close')}
        onClose={() => {
          setRollbackOpen(false);
          setRollbackReason('');
        }}
        anchor="rollback-modal"
      >
        <Stack gap={12}>
          <Field
            label={t('adminInstructions.versions.rollback_reason')}
            hint={t('adminInstructions.versions.rollback_reason_hint')}
          >
            <Textarea value={rollbackReason} onChange={setRollbackReason} anchor="rollback-reason" />
          </Field>
          {kind === 'layer' && layer !== undefined ? (
            <ActButton
              act={rollbackLayer}
              input={{ layer: layer.layer, reason: rollbackReason.trim() }}
              label={t('adminInstructions.versions.rollback_submit')}
              kind="danger"
              anchor="rollback-submit"
              reason={
                rollbackReason.trim().length < 3 ? t('adminInstructions.versions.rollback_reason') : undefined
              }
            />
          ) : null}
          {kind === 'playbook' && playbook !== undefined ? (
            <ActButton
              act={rollbackPlaybook}
              input={{ product_type: playbook.product_type, reason: rollbackReason.trim() }}
              label={t('adminInstructions.versions.rollback_submit')}
              kind="danger"
              anchor="rollback-submit"
              reason={
                rollbackReason.trim().length < 3 ? t('adminInstructions.versions.rollback_reason') : undefined
              }
            />
          ) : null}
        </Stack>
      </Modal>
    </Card>
  );
}
