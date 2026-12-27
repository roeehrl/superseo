/** Diff viewer, catalog rows and post-launch watch panel for AdminInstructions. */
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Col,
  Cols,
  Del,
  Empty,
  Facts,
  Ins,
  Link,
  List,
  ListRow,
  Mono,
  Note,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import type { InstructionVersion, PlaybookVersion } from './types.ts';

const { useGo } = screenHooks('AdminInstructions');

export interface DiffRule {
  readonly id: string;
  readonly version: number;
  readonly text: string;
  readonly source: string | null;
  readonly change: 'same' | 'added' | 'rewritten';
  readonly before: string | null;
}

export interface RetiredRule {
  readonly id: string;
  readonly version: number;
  readonly text: string;
  readonly source: string | null;
}

export function DiffCard({
  view,
  rules,
  retired,
  changes,
  noteText,
  canEdit,
  editLabel,
  editDisabledReason,
  onEdit,
  proposalId,
  catalog,
  catalogRetired,
}: {
  view: 'changes' | 'whole' | 'side_by_side';
  rules: readonly DiffRule[];
  retired: readonly RetiredRule[];
  changes: {
    readonly added: number;
    readonly rewritten: number;
    readonly retired: number;
    readonly same: number;
  };
  noteText: string;
  canEdit: boolean;
  editLabel: string;
  editDisabledReason?: string | undefined;
  onEdit: () => void;
  proposalId: string | null;
  catalog?: PlaybookVersion['catalog'] | undefined;
  catalogRetired?: PlaybookVersion['catalog_retired'] | undefined;
}) {
  const { t } = useWords();
  const go = useGo();
  const shown = view === 'changes' ? rules.filter((r) => r.change !== 'same') : rules;
  const showRetired = view === 'changes' || view === 'side_by_side' ? retired : [];
  const hasAnyDiff = shown.length > 0 || showRetired.length > 0;

  return (
    <Card
      title={t('adminInstructions.diff.rules_title')}
      note={noteText}
      level={3}
      footer={
        <>
          {proposalId === null ? null : (
            <Link href={go.to('AdminKnowledge', { proposal: proposalId })}>
              {t('adminInstructions.diff.proposal_link')}
            </Link>
          )}
          <Link href={go.to('AdminKnowledge', {})}>{t('adminInstructions.diff.knowledge_link')}</Link>
          <Button
            label={editLabel}
            size="small"
            icon="edit"
            anchor="edit-draft"
            disabled={!canEdit}
            reason={editDisabledReason}
            onPress={onEdit}
          />
        </>
      }
    >
      <Stack gap={12}>
        <Row wrap gap={8}>
          <Tag look="shallows">{t('adminInstructions.diff.summary_added', { count: changes.added })}</Tag>
          <Tag look="land">{t('adminInstructions.diff.summary_rewritten', { count: changes.rewritten })}</Tag>
          <Tag>{t('adminInstructions.diff.summary_retired', { count: changes.retired })}</Tag>
          <Text size="small" tone="dim">
            {t('adminInstructions.diff.summary_same', { count: changes.same })}
          </Text>
        </Row>

        {!hasAnyDiff ? (
          <Empty icon="doc">
            {view === 'changes'
              ? t('adminInstructions.diff.no_changes')
              : t('adminInstructions.diff.no_items')}
          </Empty>
        ) : (
          <List label={t('adminInstructions.diff.rules_title')}>
            {shown.map((rule, index) => (
              <ListRow
                key={rule.id}
                anchor={`diff-${index + 1}`}
                title={rule.id}
                last={index === shown.length - 1 && showRetired.length === 0}
                meta={
                  <Row wrap gap={6}>
                    <Tag
                      look={
                        rule.change === 'added' ? 'shallows' : rule.change === 'rewritten' ? 'land' : 'plain'
                      }
                    >
                      {rule.change === 'added'
                        ? t('adminInstructions.diff.change_added')
                        : rule.change === 'rewritten'
                          ? t('adminInstructions.diff.change_rewritten')
                          : t('adminInstructions.diff.change_same')}
                    </Tag>
                    {rule.source === null ? null : (
                      <Text size="small" tone="faint">
                        {t('adminInstructions.diff.source', { source: rule.source })}
                      </Text>
                    )}
                  </Row>
                }
              >
                {view === 'side_by_side' && rule.change === 'rewritten' && rule.before !== null ? (
                  <Cols min={240} gap={12}>
                    <Col gap={4}>
                      <Text size="small" tone="faint">
                        {t('adminInstructions.diff.before')}
                      </Text>
                      <Text size="small">
                        <Del>{rule.before}</Del>
                      </Text>
                    </Col>
                    <Col gap={4}>
                      <Text size="small" tone="faint">
                        {t('adminInstructions.diff.after')}
                      </Text>
                      <Text size="small">
                        <Ins>{rule.text}</Ins>
                      </Text>
                    </Col>
                  </Cols>
                ) : rule.change === 'rewritten' && rule.before !== null ? (
                  <Text size="small">
                    <Del>{rule.before}</Del> <Ins>{rule.text}</Ins>
                  </Text>
                ) : rule.change === 'added' ? (
                  <Text size="small">
                    <Ins>{rule.text}</Ins>
                  </Text>
                ) : (
                  <Text size="small" tone="dim">
                    {rule.text}
                  </Text>
                )}
              </ListRow>
            ))}
            {showRetired.map((rule, index) => (
              <ListRow
                key={`retired-${rule.id}`}
                anchor={`diff-${shown.length + index + 1}`}
                title={rule.id}
                last={index === showRetired.length - 1}
                meta={<Tag>{t('adminInstructions.diff.change_retired')}</Tag>}
              >
                <Text size="small">
                  <Del>{rule.text}</Del>
                </Text>
              </ListRow>
            ))}
          </List>
        )}

        {catalog === undefined ? null : (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('adminInstructions.diff.catalog_title')}
            </Text>
            {catalog.length === 0 ? (
              <Text size="small" tone="faint">
                {t('adminInstructions.diff.catalog_empty')}
              </Text>
            ) : (
              <Table
                label={t('adminInstructions.diff.catalog_title')}
                rows={view === 'changes' ? catalog.filter((r) => r.change !== 'same') : catalog}
                keyOf={(row) => row.knowledge_item_id}
                minWidth={520}
                empty={
                  <Text size="small" tone="faint">
                    {t('adminInstructions.diff.no_changes')}
                  </Text>
                }
                columns={[
                  {
                    key: 'title',
                    head: t('adminInstructions.diff.catalog_col_item'),
                    share: 3,
                    cell: (row) => (
                      <Col gap={2}>
                        <Link href={go.to('AdminKnowledge', { item: row.knowledge_item_id })}>
                          {row.title}
                        </Link>
                        {row.key === null ? null : (
                          <Mono size="tiny" tone="faint">
                            {row.key}
                          </Mono>
                        )}
                      </Col>
                    ),
                    text: (row) => row.title,
                  },
                  {
                    key: 'version',
                    head: t('adminInstructions.diff.catalog_col_version'),
                    share: 1.5,
                    cell: (row) =>
                      t('adminInstructions.diff.catalog_version', {
                        version: row.version,
                        current: row.current_version,
                      }),
                  },
                  {
                    key: 'change',
                    head: t('adminInstructions.diff.catalog_col_change'),
                    share: 1,
                    cell: (row) => (
                      <Tag
                        look={
                          row.change === 'added' ? 'shallows' : row.change === 'rewritten' ? 'land' : 'plain'
                        }
                      >
                        {row.change === 'added'
                          ? t('adminInstructions.diff.change_added')
                          : row.change === 'rewritten'
                            ? t('adminInstructions.diff.change_rewritten')
                            : t('adminInstructions.diff.change_same')}
                      </Tag>
                    ),
                    text: (row) =>
                      row.change === 'added'
                        ? t('adminInstructions.diff.change_added')
                        : row.change === 'rewritten'
                          ? t('adminInstructions.diff.change_rewritten')
                          : t('adminInstructions.diff.change_same'),
                  },
                ]}
              />
            )}
            {catalogRetired === undefined || catalogRetired.length === 0 ? null : (
              <Col gap={4}>
                <Text size="small" tone="faint">
                  {t('adminInstructions.diff.catalog_retired')}
                </Text>
                {catalogRetired.map((row) => (
                  <Text key={row.knowledge_item_id} size="small">
                    <Del>{row.title}</Del>
                  </Text>
                ))}
              </Col>
            )}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

export function WatchCard({
  watch,
}: {
  watch: NonNullable<InstructionVersion['watch'] | PlaybookVersion['watch']>;
}) {
  const { t, format } = useWords();
  const row = (
    label: string,
    before: { count: number; of: number },
    since: { count: number; of: number },
  ) => ({
    key: label,
    term: label,
    value: (
      <Row wrap gap={12}>
        <Text size="small" tone="dim">
          {`${t('adminInstructions.watch.before')}: ${t('adminInstructions.watch.ratio', before)}`}
        </Text>
        <Text size="small" weight={600}>
          {`${t('adminInstructions.watch.since')}: ${t('adminInstructions.watch.ratio', since)}`}
        </Text>
      </Row>
    ),
  });
  return (
    <Card title={t('adminInstructions.watch.title')} level={3} anchor="watch">
      <Stack gap={12}>
        <Note
          state={watch.has_worsened ? 'watch' : 'fair'}
          title={
            watch.has_worsened ? t('adminInstructions.watch.worsened') : t('adminInstructions.watch.steady')
          }
        >
          <Text size="small">
            {`${t('adminInstructions.watch.before')}: ${t('adminInstructions.watch.period', {
              from: format.day(watch.before.from),
              until: format.day(watch.before.until),
            })} · ${t('adminInstructions.watch.since')}: ${t('adminInstructions.watch.period', {
              from: format.day(watch.since.from),
              until: format.day(watch.since.until),
            })}`}
          </Text>
        </Note>
        <Facts
          termWidth={180}
          items={[
            row(t('adminInstructions.watch.sent_back'), watch.before.sent_back, watch.since.sent_back),
            row(t('adminInstructions.watch.rewritten'), watch.before.rewritten, watch.since.rewritten),
            row(
              t('adminInstructions.watch.checks_flagged'),
              watch.before.checks_flagged,
              watch.since.checks_flagged,
            ),
          ]}
        />
      </Stack>
    </Card>
  );
}
