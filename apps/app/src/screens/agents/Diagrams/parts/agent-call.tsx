/** Coding agent call preview for product.diagram_get via mcp.operation_get. Chapter 18b section 2.6. */
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { Card, Code, jsonParts, Stack, Tag, Text } from '@superseo/ui';
import type { DiagramKind } from './shared.ts';

export function AgentCallCard({
  opRead,
  productId,
  diagramKind,
  chosenNodeId,
}: {
  opRead: Read<DataOf<'main', 'mcp.operation_get'>>;
  productId: string;
  diagramKind: DiagramKind;
  chosenNodeId: string | null;
}) {
  const { t, format } = useWords();

  const callBody = {
    operation: 'product.diagram_get',
    input: {
      product_id: productId,
      diagram: diagramKind,
      ...(chosenNodeId === null ? {} : { node: chosenNodeId }),
    },
  };
  const copyText = JSON.stringify(callBody, null, 2);

  return (
    <Card
      level={2}
      title={t('diagrams.agent_call.title')}
      actions={<Tag>{opRead.state === 'ready' ? opRead.data.effect : t('diagrams.agent_call.effect')}</Tag>}
      anchor="agent-call-card"
    >
      <Reading read={opRead}>
        {(op) => (
          <Stack gap={8}>
            <Text size="small" tone="dim">
              {op.sentence}
            </Text>
            <Text size="small" face="mono" tone="faint">
              {t('diagrams.agent_call.meta', { method: op.method, path: op.path })}
            </Text>
            {op.workflow_tools.length > 0 ? (
              <Text size="small" tone="faint">
                {t('diagrams.agent_call.tools', { list: format.list(op.workflow_tools) })}
              </Text>
            ) : null}
            <Code
              label={t('diagrams.agent_call.label')}
              action={
                <CopyButton
                  text={copyText}
                  label={t('diagrams.agent_call.copy')}
                  anchor="copy-diagram-call"
                />
              }
            >
              {jsonParts(callBody)}
            </Code>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
