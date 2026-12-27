/** How a coding agent is connected: the address of the connector, the entry for its settings, and the steps. */
import { useEngine, useWords } from '@superseo/screens/define';
import { CopyButton } from '@superseo/screens/records';
import { Card, Code, Col, jsonParts, Text, Way } from '@superseo/ui';

/** The button at the head of the page goes here. */
export const connectAnchor = 'copy-address';

export function Connect() {
  const { t } = useWords();
  const { config } = useEngine();
  const url = `${config.apiOrigin}/mcp`;
  const entry = { superseo: { type: 'http', url } };
  const steps = [
    { key: 'add', label: t('agentLogins.connect.step.add'), note: t('agentLogins.connect.step.add_about') },
    {
      key: 'open',
      label: t('agentLogins.connect.step.open'),
      note: t('agentLogins.connect.step.open_about'),
    },
    {
      key: 'choose',
      label: t('agentLogins.connect.step.choose'),
      note: t('agentLogins.connect.step.choose_about'),
    },
    {
      key: 'here',
      label: t('agentLogins.connect.step.here'),
      note: t('agentLogins.connect.step.here_about'),
    },
  ];
  return (
    <Card title={t('agentLogins.connect')} anchor="connect">
      <Col gap={16}>
        <Code
          label={t('agentLogins.connect.address')}
          action={
            <CopyButton text={url} label={t('agentLogins.connect.copy_address')} anchor={connectAnchor} />
          }
        >
          {url}
        </Code>
        <Code
          label={t('agentLogins.connect.line')}
          action={
            <CopyButton
              text={JSON.stringify(entry, null, 2)}
              label={t('agentLogins.connect.copy_line')}
              anchor="copy-entry"
            />
          }
        >
          {jsonParts(entry)}
        </Code>
        <Text size="small" tone="dim">
          {t('agentLogins.connect.no_key')}
        </Text>
        <Way
          label={t('agentLogins.connect.steps')}
          tall
          words={{
            done: t('records.way.done'),
            now: t('records.way.now'),
            ahead: t('records.way.ahead'),
            failed: t('records.way.failed'),
          }}
          steps={steps.map((step) => ({ ...step, state: 'ahead' as const }))}
        />
      </Col>
    </Card>
  );
}
