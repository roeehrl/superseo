/** Rules and starting defaults cards for Sequences. Chapter 18a section 11.5. */
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Cols,
  type Column,
  Grow,
  Note,
  Row,
  Stack,
  Table,
  Text,
  Way,
} from '@superseo/ui';

const { useGo } = screenHooks('Sequences');

interface DefaultRow {
  readonly key: string;
  readonly kind: string;
  readonly messages: string;
  readonly apart: string;
  readonly detail: string;
  readonly blocked?: boolean;
}

export function RulesAndDefaults({
  proposedCount,
  hasChoices,
  onPropose,
  canPropose,
  proposeReason,
}: {
  proposedCount: number;
  hasChoices: boolean;
  onPropose: () => void;
  canPropose: boolean;
  proposeReason: string | null;
}) {
  const { t } = useWords();
  const go = useGo();

  const defaultRows: readonly DefaultRow[] = [
    {
      key: 'buyers',
      kind: t('sequences.defaults.buyers.kind'),
      messages: t('sequences.defaults.buyers.messages'),
      apart: t('sequences.defaults.buyers.apart'),
      detail: t('sequences.defaults.buyers.and'),
    },
    {
      key: 'editors',
      kind: t('sequences.defaults.editors.kind'),
      messages: t('sequences.defaults.editors.messages'),
      apart: t('sequences.defaults.editors.apart'),
      detail: t('sequences.defaults.editors.and'),
    },
    {
      key: 'creators',
      kind: t('sequences.defaults.creators.kind'),
      messages: t('sequences.defaults.creators.messages'),
      apart: t('sequences.defaults.creators.apart'),
      detail: t('sequences.defaults.creators.and'),
    },
    {
      key: 'maintainers',
      kind: t('sequences.defaults.maintainers.kind'),
      messages: t('sequences.defaults.maintainers.messages'),
      apart: t('sequences.defaults.maintainers.apart'),
      detail: t('sequences.defaults.maintainers.and'),
      blocked: true,
    },
  ];

  const defaultColumns: readonly Column<DefaultRow>[] = [
    {
      key: 'kind',
      head: t('sequences.defaults.col.kind'),
      share: 1.1,
      cell: (row) => (
        <Text size="small" weight={600}>
          {row.kind}
        </Text>
      ),
    },
    {
      key: 'messages',
      head: t('sequences.defaults.col.messages'),
      share: 1.2,
      text: (row) => row.messages,
      cell: (row) =>
        row.blocked ? <Chip state="plain">{row.messages}</Chip> : <Text size="small">{row.messages}</Text>,
    },
    {
      key: 'apart',
      head: t('sequences.defaults.col.apart'),
      share: 0.9,
      cell: (row) => (
        <Text size="small" tone={row.blocked ? 'faint' : 'ink'}>
          {row.apart}
        </Text>
      ),
    },
    {
      key: 'and',
      head: t('sequences.defaults.col.and'),
      share: 2.5,
      cell: (row) => (
        <Text size="small" tone="dim">
          {row.detail}
        </Text>
      ),
    },
  ];

  return (
    <Stack gap={16}>
      <Card
        title={t('sequences.rule.title')}
        footer={
          <Text size="tiny" tone="faint">
            {t('sequences.rule.footer')}
          </Text>
        }
      >
        <Stack gap={16}>
          <Way
            label={t('sequences.rule.title')}
            words={{
              done: t('sequences.rule.way.done'),
              now: t('sequences.rule.way.now'),
              ahead: t('sequences.rule.way.ahead'),
              failed: t('sequences.rule.way.failed'),
            }}
            steps={[
              {
                key: 'draft',
                label: t('sequences.rule.step.draft'),
                note: t('sequences.rule.step.draft_note'),
                state: 'done',
              },
              {
                key: 'checks',
                label: t('sequences.rule.step.checks'),
                note: t('sequences.rule.step.checks_note'),
                state: 'done',
              },
              {
                key: 'release',
                label: t('sequences.rule.step.release'),
                note: t('sequences.rule.step.release_note'),
                state: 'now',
              },
              {
                key: 'send',
                label: t('sequences.rule.step.send'),
                note: t('sequences.rule.step.send_note'),
                state: 'ahead',
              },
              {
                key: 'end',
                label: t('sequences.rule.step.end'),
                note: t('sequences.rule.step.end_note'),
                state: 'ahead',
              },
            ]}
          />
          <Cols min={240} gap={12}>
            <Card label={t('sequences.rule.may_title')} ground="chart">
              <Stack gap={6}>
                <Text size="tiny" weight={600} tone="faint">
                  {t('sequences.rule.may_title')}
                </Text>
                <Text size="small">{t('sequences.rule.may.1')}</Text>
                <Text size="small">{t('sequences.rule.may.2')}</Text>
                <Text size="small">{t('sequences.rule.may.3')}</Text>
                <Text size="small">{t('sequences.rule.may.4')}</Text>
              </Stack>
            </Card>
            <Card label={t('sequences.rule.new_title')} ground="chart">
              <Stack gap={6}>
                <Text size="tiny" weight={600} tone="faint">
                  {t('sequences.rule.new_title')}
                </Text>
                <Text size="small">{t('sequences.rule.new.1')}</Text>
                <Text size="small">{t('sequences.rule.new.2')}</Text>
                <Text size="small">{t('sequences.rule.new.3')}</Text>
                <Text size="small">{t('sequences.rule.new.4')}</Text>
              </Stack>
            </Card>
          </Cols>
          <Note
            title={t('sequences.rule.standing_title')}
            state="sea"
            actions={
              <Row wrap gap={8}>
                <Button
                  label={t('sequences.propose_standing')}
                  size="small"
                  disabled={!canPropose || !hasChoices}
                  reason={proposeReason ?? (!hasChoices ? t('sequences.rule.standing_none') : undefined)}
                  onPress={onPropose}
                  anchor="propose-standing"
                />
                <Button
                  label={t('sequences.open_standing')}
                  size="small"
                  kind="ghost"
                  href={go.to('StandingApprovals', {})}
                />
              </Row>
            }
          >
            <Stack gap={6}>
              <Text size="small">{t('sequences.rule.standing_body')}</Text>
              {proposedCount > 0 ? (
                <Row>
                  <Chip state="magenta">
                    {t('sequences.rule.standing_proposed', { count: proposedCount })}
                  </Chip>
                  <Grow />
                </Row>
              ) : null}
            </Stack>
          </Note>
        </Stack>
      </Card>

      <Card title={t('sequences.defaults.title')} note={t('sequences.defaults.note')} body="flush">
        <Table
          label={t('sequences.defaults.title')}
          columns={defaultColumns}
          rows={defaultRows}
          keyOf={(row) => row.key}
          minWidth={600}
        />
      </Card>
    </Stack>
  );
}
