/** Own subagent types: list, save (form modal) and remove (DANGER confirm). Chapter 18b section 2.1. */
import { ownSubagentTypes } from '@superseo/api-contract/manifest/agents';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import type { AgentTypeShown } from './shared.ts';

const { useAct, useForm } = screenHooks('Agents');

type PermissionSet = (typeof ownSubagentTypes.permission_sets)[number];

interface DraftForm {
  readonly agent_id?: string;
  readonly name: string;
  readonly permission_set: PermissionSet;
  readonly instructionsText: string;
  readonly resultSchemaText: string;
  readonly mcpServerUrl: string;
}

const defaultSchema = '{\n  "type": "object",\n  "properties": {}\n}';

function TypeFormModal({ editing, onClose }: { editing: AgentTypeShown | null; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);

  const [draft, setDraft] = useState<DraftForm>(() => ({
    ...(editing?.id ? { agent_id: editing.id } : {}),
    name: editing?.name ?? '',
    permission_set: (editing?.permission_set as PermissionSet | null) ?? ownSubagentTypes.permission_sets[0],
    instructionsText: editing?.own?.instructions.map((item) => item.text).join('\n') ?? '',
    resultSchemaText:
      editing?.own?.result_schema !== undefined
        ? JSON.stringify(editing.own.result_schema, null, 2)
        : defaultSchema,
    mcpServerUrl: editing?.own?.mcp_server_url ?? '',
  }));
  const [jsonError, setJsonError] = useState<string | null>(null);

  const initialSource =
    editing === null
      ? undefined
      : {
          name: editing.name,
          permission_set:
            (editing.permission_set as PermissionSet | null) ?? ownSubagentTypes.permission_sets[0],
          instructions: editing.own?.instructions.map((item) => item.text) ?? [],
          result_schema: editing.own?.result_schema ?? {},
          mcp_server_url: editing.own?.mcp_server_url ?? null,
        };

  const form = useForm('agent.type_save', {
    initial: {
      ...(draft.agent_id !== undefined ? { agent_id: draft.agent_id } : {}),
      name: draft.name,
      permission_set: draft.permission_set,
      instructions: draft.instructionsText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
      result_schema: {},
      mcp_server_url: draft.mcpServerUrl.trim() === '' ? null : draft.mcpServerUrl.trim(),
    },
    source: initialSource,
    refresh: ['agent.type_list', 'agent.get'],
    onDone: () => {
      onClose();
    },
  });

  const currentInstructions = draft.instructionsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const currentMcp = draft.mcpServerUrl.trim() === '' ? null : draft.mcpServerUrl.trim();

  const submit = () => {
    let parsedSchema: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(draft.resultSchemaText);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        setJsonError(t('agents.types.form.invalid_json'));
        return;
      }
      parsedSchema = parsed as Record<string, unknown>;
    } catch {
      setJsonError(t('agents.types.form.invalid_json'));
      return;
    }
    setJsonError(null);

    form.set({
      name: draft.name,
      permission_set: draft.permission_set,
      instructions: currentInstructions,
      result_schema: parsedSchema,
      mcp_server_url: currentMcp,
    });
    void form.submit();
  };

  return (
    <Modal
      open
      title={editing === null ? t('agents.types.form.title.new') : t('agents.types.form.title.edit')}
      closeLabel={t('agents.types.form.close')}
      onClose={onClose}
      anchor="type-form-modal"
      footer={
        <>
          <Button label={t('agents.types.form.close')} onPress={onClose} />
          <Button
            label={t('agents.types.form.save')}
            kind="primary"
            busy={form.act.isBusy}
            disabled={form.act.whyNot !== null}
            reason={form.act.whyNot ?? undefined}
            call={{
              operation: 'agent.type_save',
              input: {
                ...(draft.agent_id !== undefined ? { agent_id: draft.agent_id } : {}),
                name: draft.name,
                permission_set: draft.permission_set,
                instructions: currentInstructions,
                result_schema: {},
                mcp_server_url: currentMcp,
              },
            }}
            anchor="type-form-save"
            onPress={submit}
          />
        </>
      }
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            name: t('agents.types.form.name'),
            permission_set: t('agents.types.form.permission_set'),
            instructions: t('agents.types.form.instructions'),
            result_schema: t('agents.types.form.result_schema'),
            mcp_server_url: t('agents.types.form.mcp_server_url'),
          }}
        />
        <ActAnswer act={form.act} label={t('agents.types.form.save')} done={t('agents.types.form.saved')} />
        <Field label={t('agents.types.form.name')}>
          <Input
            label={t('agents.types.form.name')}
            value={draft.name}
            onChange={(value: string) => {
              setDraft((prev) => ({ ...prev, name: value }));
              form.set({ name: value });
            }}
            anchor="type-name"
          />
        </Field>
        <Field label={t('agents.types.form.permission_set')}>
          <Select
            label={t('agents.types.form.permission_set')}
            value={draft.permission_set}
            onChange={(value) => {
              const next = value as PermissionSet;
              setDraft((prev) => ({ ...prev, permission_set: next }));
              form.set({ permission_set: next });
            }}
            options={ownSubagentTypes.permission_sets.map((key) => ({ value: key, label: key }))}
            closeLabel={t('agents.types.close_list')}
            anchor="type-permission-set"
          />
        </Field>
        <Field label={t('agents.types.form.instructions')} note={t('agents.types.form.instructions_note')}>
          <Textarea
            label={t('agents.types.form.instructions')}
            value={draft.instructionsText}
            onChange={(value: string) => {
              setDraft((prev) => ({ ...prev, instructionsText: value }));
              form.set({
                instructions: value
                  .split('\n')
                  .map((line) => line.trim())
                  .filter((line) => line.length > 0),
              });
            }}
            anchor="type-instructions"
          />
        </Field>
        <Field label={t('agents.types.form.result_schema')}>
          <Textarea
            label={t('agents.types.form.result_schema')}
            value={draft.resultSchemaText}
            onChange={(value: string) => {
              setDraft((prev) => ({ ...prev, resultSchemaText: value }));
              setJsonError(null);
            }}
            anchor="type-result-schema"
          />
        </Field>
        {jsonError === null ? null : <Note state="foul" title={jsonError} />}
        <Field label={t('agents.types.form.mcp_server_url')} note={t('agents.types.form.mcp_note')}>
          <Input
            label={t('agents.types.form.mcp_server_url')}
            value={draft.mcpServerUrl}
            onChange={(value: string) => {
              setDraft((prev) => ({ ...prev, mcpServerUrl: value }));
              form.set({ mcp_server_url: value.trim() === '' ? null : value.trim() });
            }}
            anchor="type-mcp-url"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function OwnTypesCard({ typesRead }: { typesRead: Read<DataOf<'main', 'agent.type_list'>> }) {
  const { t } = useWords();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentTypeShown | null>(null);
  const removeAct = useAct('agent.type_remove', { refresh: ['agent.type_list', 'agent.get'] });

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (one: AgentTypeShown) => {
    setEditing(one);
    setModalOpen(true);
  };

  return (
    <Card
      level={2}
      title={t('agents.types.title')}
      actions={
        <Button
          size="small"
          icon="plus"
          label={t('agents.types.new')}
          anchor="new-agent-type"
          onPress={openNew}
        />
      }
      anchor="own-types"
    >
      <Text size="small" tone="dim">
        {t('agents.types.sub')}
      </Text>
      <ActAnswer
        act={removeAct}
        label={t('agents.types.title')}
        done={
          removeAct.now.state === 'ok'
            ? t('agents.types.remove.done', { name: removeAct.now.data.name })
            : undefined
        }
      />
      <Reading read={typesRead}>
        {(data) => {
          const ownTypes = data.items.filter((one) => one.is_own);
          if (ownTypes.length === 0) {
            return <Empty>{t('agents.types.empty')}</Empty>;
          }
          return (
            <List label={t('agents.types.title')}>
              {ownTypes.map((one) => (
                <ListRow
                  key={one.id ?? one.name}
                  title={one.name}
                  meta={
                    <Stack gap={4}>
                      <Row wrap gap={8}>
                        {one.permission_set !== null ? (
                          <Tag>{t('agents.types.permission_set', { set: one.permission_set })}</Tag>
                        ) : null}
                        {one.own?.paused ? <Chip state="watch">{t('agents.types.paused')}</Chip> : null}
                        {one.own?.removed_at !== null && one.own?.removed_at !== undefined ? (
                          <Chip state="foul">{t('agents.types.removed')}</Chip>
                        ) : null}
                      </Row>
                      {one.own?.draft !== null && one.own?.draft !== undefined ? (
                        <Text size="small" tone="dim">
                          {t('agents.types.draft_waiting', { version: one.own.draft.version })}
                        </Text>
                      ) : null}
                    </Stack>
                  }
                  trail={
                    <Row wrap gap={4}>
                      <Button
                        size="small"
                        kind="ghost"
                        label={t('agents.types.edit', { name: one.name })}
                        anchor={`edit-type-${one.id ?? one.name}`}
                        onPress={() => openEdit(one)}
                      />
                      {one.id !== null && one.own?.removed_at === null ? (
                        <ActButton
                          act={removeAct}
                          input={{ agent_id: one.id }}
                          label={t('agents.types.remove', { name: one.name })}
                          size="small"
                          kind="ghost"
                          icon="trash"
                          anchor={`remove-type-${one.id}`}
                          elsewhere
                        />
                      ) : null}
                    </Row>
                  }
                />
              ))}
            </List>
          );
        }}
      </Reading>
      {modalOpen ? (
        <TypeFormModal
          editing={editing}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
        />
      ) : null}
    </Card>
  );
}
