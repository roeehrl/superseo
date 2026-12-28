/** Instructions and playbooks: `/instructions`. Chapter 18b section 5.11. */
import { Reading } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Empty,
  MainAside,
  Note,
  PageHead,
  Row,
  SectionHead,
  Segments,
  Select,
  Stack,
} from '@superseo/ui';
import { useState } from 'react';
import { AssembledOrderModal, AssemblyCard } from './parts/assembly.tsx';
import { DiffCard, WatchCard } from './parts/diff.tsx';
import { LayerDraftModal, PlaybookDraftModal } from './parts/editor.tsx';
import { EvaluationRunCard, GateCard } from './parts/gate.tsx';
import {
  type InstructionLayer,
  instructionStateWords,
  type OpenTarget,
  type PlaybookEntry,
  playbookStateWords,
  productTypeWords,
  viewWords,
} from './parts/types.ts';
import { VersionsCard } from './parts/versions.tsx';

const { useRead, useParams, useGo } = screenHooks('AdminInstructions');

function pickTarget(
  layers: readonly InstructionLayer[],
  playbooks: readonly PlaybookEntry[],
  layerParam: string | null,
  playbookParam: string | null,
): { target: OpenTarget | null; missingParam: boolean } {
  let missingParam = false;
  if (layerParam !== null) {
    const found = layers.find((l) => l.layer === layerParam);
    if (found !== undefined) return { target: { kind: 'layer', layer: found }, missingParam: false };
    missingParam = true;
  }
  if (playbookParam !== null) {
    const found = playbooks.find((p) => p.product_type === playbookParam);
    if (found !== undefined) return { target: { kind: 'playbook', playbook: found }, missingParam: false };
    missingParam = true;
  }
  const waitingPlaybook = playbooks.find((p) => p.waiting.length > 0);
  if (waitingPlaybook !== undefined)
    return { target: { kind: 'playbook', playbook: waitingPlaybook }, missingParam };
  const livePlaybook = playbooks.find((p) => p.live_version !== null);
  if (livePlaybook !== undefined)
    return { target: { kind: 'playbook', playbook: livePlaybook }, missingParam };
  const firstLayer = layers[0];
  if (firstLayer !== undefined) return { target: { kind: 'layer', layer: firstLayer }, missingParam };
  const firstPlaybook = playbooks[0];
  return {
    target: firstPlaybook === undefined ? null : { kind: 'playbook', playbook: firstPlaybook },
    missingParam,
  };
}

function AdminInstructions() {
  const { t } = useWords();
  const { words } = useEngine();
  const role = useRole();
  const [params, setParams] = useParams();
  const go = useGo();
  const [assembledOpen, setAssembledOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  const instructionList = useRead(
    'instruction.list',
    {},
    { events: ['proposal.approved', 'proposal.rolled_back'] },
  );
  const playbookList = useRead(
    'playbook.list',
    {},
    { events: ['proposal.approved', 'proposal.rolled_back'] },
  );

  const layers = instructionList.data?.layers ?? [];
  const playbooks = playbookList.data?.playbooks ?? [];
  const lockedCount = layers.filter((l) => l.locked).length;
  const baseCount = layers.length - lockedCount;
  const listsReady = instructionList.state === 'ready' && playbookList.state === 'ready';
  const { target, missingParam } = pickTarget(layers, playbooks, params.layer, params.playbook);

  const versionNum = params.version === null ? undefined : Number(params.version);
  const compareNum = params.compare === null ? undefined : Number(params.compare);

  const layerDetail = useRead(
    'instruction.get',
    target?.kind === 'layer'
      ? {
          layer: target.layer.layer,
          ...(versionNum === undefined || Number.isNaN(versionNum) ? {} : { version: versionNum }),
          ...(compareNum === undefined || Number.isNaN(compareNum) ? {} : { compare: compareNum }),
        }
      : null,
    { events: ['proposal.approved', 'proposal.rolled_back'] },
  );
  const playbookDetail = useRead(
    'playbook.get',
    target?.kind === 'playbook'
      ? {
          product_type: target.playbook.product_type,
          ...(versionNum === undefined || Number.isNaN(versionNum) ? {} : { version: versionNum }),
          ...(compareNum === undefined || Number.isNaN(compareNum) ? {} : { compare: compareNum }),
        }
      : null,
    { events: ['proposal.approved', 'proposal.rolled_back'] },
  );

  const waiting = playbooks.find((p) => p.waiting.length > 0);
  const title =
    instructionList.state === 'loading' && instructionList.data == null
      ? t('adminInstructions.title.loading')
      : waiting !== undefined
        ? t('adminInstructions.title.waiting', {
            version: waiting.waiting[0] ?? 1,
            playbook: t(productTypeWords[waiting.product_type]),
          })
        : t('adminInstructions.title.none_waiting', {
            locked: lockedCount,
            base: baseCount,
            playbooks: playbooks.length,
          });

  const isAdmin = role === 'admin' || role === 'owner';
  const isOwner = role === 'owner';

  const openTitle =
    target?.kind === 'layer'
      ? target.layer.name
      : target?.kind === 'playbook'
        ? t(productTypeWords[target.playbook.product_type])
        : '';

  const openVersionOptions =
    target?.kind === 'layer'
      ? target.layer.versions.map((v) => ({
          value: String(v.version),
          label: t('adminInstructions.open.version_option', {
            version: v.version,
            state: t(instructionStateWords[v.state]),
          }),
        }))
      : target?.kind === 'playbook'
        ? target.playbook.versions.map((v) => ({
            value: String(v.version),
            label: t('adminInstructions.open.version_option', {
              version: v.version,
              state: t(playbookStateWords[v.state]),
            }),
          }))
        : [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('adminInstructions.eyebrow', {
          locked: lockedCount,
          base: baseCount,
          playbooks: playbooks.length,
        })}
        title={title}
        sub={t('adminInstructions.sub')}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('adminInstructions.actions.assembled')}
              icon="layers"
              anchor="see-assembled"
              disabled={instructionList.data == null}
              onPress={() => setAssembledOpen(true)}
            />
            <Button
              label={t('adminInstructions.actions.evaluations')}
              icon="flask"
              href={go.to('AdminEvaluations', {})}
            />
          </Row>
        }
      />

      <Reading read={instructionList}>
        {(instData) => (
          <Reading read={playbookList}>
            {(pbData) => <AssemblyCard instructions={instData} playbooks={pbData} selected={target} />}
          </Reading>
        )}
      </Reading>

      {listsReady && missingParam ? (
        <Note state="watch" title={t('adminInstructions.open.gone')} anchor="missing-target-note" />
      ) : null}

      {savedVersion === null ? null : (
        <Note
          state="fair"
          told
          anchor="draft-saved-banner"
          title={t('adminInstructions.editor.saved', { version: savedVersion })}
        />
      )}

      {target === null ? (
        <Card level={2}>
          <Empty icon="layers">{t('adminInstructions.open.select_none')}</Empty>
        </Card>
      ) : (
        <Stack gap={16}>
          <SectionHead
            index={t('adminInstructions.open.eyebrow')}
            title={openTitle}
            level={2}
            actions={
              <Row wrap gap={8} align="center">
                {openVersionOptions.length === 0 ? null : (
                  <>
                    <Select
                      label={t('adminInstructions.open.version_label')}
                      value={
                        params.version === null
                          ? String(
                              target.kind === 'layer'
                                ? (layerDetail.data?.version ?? target.layer.versions[0]?.version ?? 1)
                                : (playbookDetail.data?.version ?? target.playbook.versions[0]?.version ?? 1),
                            )
                          : String(params.version)
                      }
                      onChange={(value) => setParams({ version: Number(value) })}
                      closeLabel={words('answer.close')}
                      options={openVersionOptions}
                    />
                    <Select
                      label={t('adminInstructions.open.compare_label')}
                      value={params.compare === null ? '' : String(params.compare)}
                      onChange={(value) => setParams({ compare: value === '' ? null : Number(value) })}
                      closeLabel={words('answer.close')}
                      options={[
                        { value: '', label: t('adminInstructions.open.compare_none') },
                        ...openVersionOptions,
                      ]}
                    />
                  </>
                )}
                <Segments
                  label={t('adminInstructions.open.view_label')}
                  value={params.view}
                  onChange={(view) => setParams({ view })}
                  options={(['changes', 'whole', 'side_by_side'] as const).map((value) => ({
                    value,
                    label: t(viewWords[value]),
                    anchor: `view-${value}`,
                  }))}
                />
              </Row>
            }
          />

          {target.kind === 'layer' ? (
            <Reading read={layerDetail}>
              {(data) => {
                const canEdit = target.layer.locked ? isOwner : isAdmin;
                return (
                  <MainAside
                    aside={
                      <Stack gap={16}>
                        <GateCard
                          kind="layer"
                          locked={target.layer.locked}
                          layerKey={data.layer}
                          version={data.version}
                          state={data.state}
                          gate={data.gate}
                          overrideReason={data.override_reason}
                        />
                        <VersionsCard kind="layer" layer={target.layer} selectedVersion={data.version} />
                      </Stack>
                    }
                  >
                    <Stack gap={16}>
                      <DiffCard
                        view={params.view}
                        rules={data.rules}
                        retired={data.retired}
                        changes={data.changes}
                        noteText={t('adminInstructions.diff.rules_note', {
                          items: data.items,
                          tokens: data.tokens,
                        })}
                        canEdit={canEdit}
                        editLabel={
                          data.state === 'draft'
                            ? t('adminInstructions.diff.edit_draft')
                            : t('adminInstructions.diff.new_draft')
                        }
                        editDisabledReason={
                          target.layer.locked && !isOwner
                            ? t('adminInstructions.assembly.locked_badge')
                            : undefined
                        }
                        onEdit={() => {
                          setSavedVersion(null);
                          setEditorOpen(true);
                        }}
                        proposalId={data.proposal_id}
                      />
                      {data.watch === null ? null : <WatchCard watch={data.watch} />}
                      <EvaluationRunCard evalRunId={data.gate.comparison?.id ?? null} />
                      <LayerDraftModal
                        key={`${data.layer}:${data.version}:${editorOpen ? 'open' : 'closed'}`}
                        open={editorOpen}
                        version={data}
                        onClose={() => setEditorOpen(false)}
                        onSaved={setSavedVersion}
                      />
                    </Stack>
                  </MainAside>
                );
              }}
            </Reading>
          ) : (
            <Reading read={playbookDetail}>
              {(data) => (
                <MainAside
                  aside={
                    <Stack gap={16}>
                      <GateCard
                        kind="playbook"
                        locked={false}
                        productType={data.product_type}
                        version={data.version}
                        state={data.state}
                        gate={data.gate}
                        override={data.override}
                      />
                      <VersionsCard
                        kind="playbook"
                        playbook={target.playbook}
                        selectedVersion={data.version}
                      />
                    </Stack>
                  }
                >
                  <Stack gap={16}>
                    <DiffCard
                      view={params.view}
                      rules={data.layer}
                      retired={data.layer_retired}
                      changes={data.changes.items}
                      noteText={t('adminInstructions.diff.playbook_rules_note', {
                        items: data.items,
                        rows: data.rows,
                      })}
                      canEdit={isAdmin}
                      editLabel={
                        data.state === 'draft'
                          ? t('adminInstructions.diff.edit_draft')
                          : t('adminInstructions.diff.new_draft')
                      }
                      onEdit={() => {
                        setSavedVersion(null);
                        setEditorOpen(true);
                      }}
                      proposalId={null}
                      catalog={data.catalog}
                      catalogRetired={data.catalog_retired}
                    />
                    {data.watch === null ? null : <WatchCard watch={data.watch} />}
                    <EvaluationRunCard evalRunId={data.gate.comparison?.id ?? null} />
                    <PlaybookDraftModal
                      key={`${data.product_type}:${data.version}:${editorOpen ? 'open' : 'closed'}`}
                      open={editorOpen}
                      version={data}
                      onClose={() => setEditorOpen(false)}
                      onSaved={setSavedVersion}
                    />
                  </Stack>
                </MainAside>
              )}
            </Reading>
          )}
        </Stack>
      )}

      <AssembledOrderModal
        open={assembledOpen}
        order={instructionList.data?.order ?? []}
        onClose={() => setAssembledOpen(false)}
      />
    </Stack>
  );
}

export default defineScreen('AdminInstructions', {
  Component: AdminInstructions,
  title: (t) => t('screen.AdminInstructions'),
});
