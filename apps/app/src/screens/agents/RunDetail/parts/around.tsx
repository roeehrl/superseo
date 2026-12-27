/** Around this run: serves, parent, subagents, copies, approvals, standing approval, audit rows and trace id. Chapter 18b section 2.3. */
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton, useRecordAddress } from '@superseo/screens/records';
import { Button, Card, Chip, Facts, Link, List, ListRow, Row, Stack, Tag, Text } from '@superseo/ui';
import {
  approvalStateWords,
  copyKindWords,
  type RunDetailData,
  recordKindWords,
  runChipState,
  runStateWords,
  shortId,
} from './shared.ts';

const { useGo } = screenHooks('RunDetail');

export function AroundRunCard({
  run,
  standingRead,
}: {
  run: RunDetailData;
  standingRead: Read<DataOf<'main', 'standing.get'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const recordAddress = useRecordAddress();

  const standing = standingRead.state === 'ready' ? standingRead.data : null;

  return (
    <Card level={2} title={t('runDetail.around.title')} anchor="around">
      <Stack gap={12}>
        <Facts
          items={[
            {
              key: 'trace',
              term: t('runDetail.around.trace_id'),
              value: (
                <Row wrap gap={8}>
                  <Text size="small" face="mono">
                    {run.trace_id}
                  </Text>
                  <CopyButton
                    text={run.trace_id}
                    label={t('runDetail.around.copy_trace')}
                    anchor="copy-trace-id"
                  />
                </Row>
              ),
            },
            {
              key: 'audit',
              term: t('runDetail.around.audit'),
              value: (
                <Row wrap gap={8}>
                  <Text size="small">{t('runDetail.around.audit_count', { count: run.audit_rows })}</Text>
                  <Link href={go.to('AccessLog', {})}>{t('runDetail.around.access_log')}</Link>
                </Row>
              ),
            },
          ]}
        />

        {run.serves.length > 0 ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.serves')}
            </Text>
            <List label={t('runDetail.around.serves')}>
              {run.serves.map((item) => {
                const href = recordAddress(item.kind, item.id);
                const kindLabel =
                  item.kind in recordKindWords
                    ? t(recordKindWords[item.kind as keyof typeof recordKindWords])
                    : item.kind;
                return (
                  <ListRow
                    key={`${item.kind}-${item.id}`}
                    title={item.name ?? shortId(item.id)}
                    {...(href !== null ? { href } : {})}
                    trail={<Tag>{kindLabel}</Tag>}
                  />
                );
              })}
            </List>
          </Stack>
        ) : null}

        {run.parent !== null ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.parent')}
            </Text>
            <Row wrap gap={8}>
              <Link href={go.to('RunDetail', { run: run.parent.run_id })}>
                {`${run.parent.agent_name} (${shortId(run.parent.run_id)})`}
              </Link>
              <Chip state={runChipState[run.parent.state]}>{t(runStateWords[run.parent.state])}</Chip>
            </Row>
          </Stack>
        ) : null}

        {run.subagents.length > 0 ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.subagents')}
            </Text>
            <List label={t('runDetail.around.subagents')}>
              {run.subagents.map((sub) => (
                <ListRow
                  key={sub.run_id}
                  title={`${sub.agent_name} (${shortId(sub.run_id)})`}
                  href={go.to('RunDetail', { run: sub.run_id })}
                  trail={<Chip state={runChipState[sub.state]}>{t(runStateWords[sub.state])}</Chip>}
                />
              ))}
            </List>
          </Stack>
        ) : null}

        {run.copies.length > 0 ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.copies')}
            </Text>
            <List label={t('runDetail.around.copies')}>
              {run.copies.map((copy) => (
                <ListRow
                  key={copy.run_id}
                  title={`${t(copyKindWords[copy.kind])} · ${shortId(copy.run_id)}`}
                  href={go.to('RunDetail', { run: copy.run_id })}
                  meta={
                    <Text size="small" tone="faint">
                      {format.dateTime(copy.created_at)}
                    </Text>
                  }
                  trail={<Chip state={runChipState[copy.state]}>{t(runStateWords[copy.state])}</Chip>}
                />
              ))}
            </List>
          </Stack>
        ) : null}

        {run.approvals.length > 0 ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.approvals')}
            </Text>
            <List label={t('runDetail.around.approvals')}>
              {run.approvals.map((app) => (
                <ListRow
                  key={app.id}
                  title={`${app.operation} · ${shortId(app.id)}`}
                  href={go.to('ApprovalDetail', { approval: app.id })}
                  meta={
                    <Text size="small" tone="faint">
                      {app.state in approvalStateWords
                        ? t(approvalStateWords[app.state as keyof typeof approvalStateWords])
                        : app.state}
                    </Text>
                  }
                  trail={
                    app.standing_approval_id !== null ? (
                      <Button
                        size="small"
                        kind="ghost"
                        label={t('runDetail.around.standing')}
                        href={go.to('StandingApprovalDetail', { standing: app.standing_approval_id })}
                      />
                    ) : undefined
                  }
                />
              ))}
            </List>
          </Stack>
        ) : null}

        {standing !== null ? (
          <Stack gap={4}>
            <Text weight={600} size="small">
              {t('runDetail.around.standing')}
            </Text>
            <Text size="small" tone="dim">
              {standing.sentence}
            </Text>
            <Link href={go.to('StandingApprovalDetail', { standing: standing.id })}>
              {shortId(standing.id)}
            </Link>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}
