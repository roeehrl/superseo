/** Proposed change review card (with provisional banner, diff, approve/reject) and venue detail drawer. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Del,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Ins,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { formatValue, resultTone, resultWords, type VenueCheck, type VenueFull } from './types.ts';

const { useRead, useAct } = screenHooks('AdminRulebook');

function ChangeReviewBody({
  change,
  venue,
  onEdit,
}: {
  change: VenueCheck;
  venue: VenueFull | null;
  onEdit?: (venue: VenueFull) => void;
}) {
  const { t, format } = useWords();
  const [note, setNote] = useState('');
  const [answer, setAnswer] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const approve = useAct('venue.change_approve', {
    refresh: ['venue.list', 'venue.due', 'venue.get', 'venue.request_list'],
  });
  const reject = useAct('venue.change_reject', {
    refresh: ['venue.list', 'venue.due', 'venue.get', 'venue.request_list'],
    onDone: () => {
      setRejectOpen(false);
      setRejectReason('');
    },
  });

  return (
    <Card
      title={venue?.community ?? venue?.name ?? change.id}
      level={3}
      anchor={`change-${change.id}`}
      actions={
        <Row wrap gap={6}>
          <Chip state={resultTone(change.result)}>{t(resultWords[change.result])}</Chip>
          {change.is_provisional ? <Chip state="magenta">{t('adminRulebook.state.provisional')}</Chip> : null}
        </Row>
      }
      footer={
        <Stack gap={12}>
          <Row wrap gap={8}>
            <ActButton
              act={approve}
              input={{
                change_id: change.id,
                ...(note.trim() === '' ? {} : { note: note.trim() }),
                ...(answer.trim() === '' ? {} : { answer: answer.trim() }),
              }}
              label={t('adminRulebook.change.approve')}
              kind="primary"
              icon="check"
              anchor="change-approve"
              done={t('adminRulebook.change.approved_done', { count: 0 })}
            />
            <Button
              label={
                change.is_provisional
                  ? t('adminRulebook.change.reject_undo')
                  : t('adminRulebook.change.reject')
              }
              icon="x"
              anchor="change-reject-open"
              onPress={() => setRejectOpen(!rejectOpen)}
            />
            {venue !== null && onEdit !== undefined ? (
              <Button
                label={t('adminRulebook.change.edit_first')}
                icon="edit"
                anchor="change-edit-first"
                onPress={() => onEdit(venue)}
              />
            ) : null}
          </Row>

          {rejectOpen ? (
            <Stack gap={8}>
              <Field label={t('adminRulebook.change.reject_reason')}>
                <Textarea value={rejectReason} onChange={setRejectReason} anchor="change-reject-reason" />
              </Field>
              <ActButton
                act={reject}
                input={{
                  change_id: change.id,
                  reason: rejectReason.trim(),
                  ...(answer.trim() === '' ? {} : { answer: answer.trim() }),
                }}
                label={
                  change.is_provisional
                    ? t('adminRulebook.change.reject_undo')
                    : t('adminRulebook.change.reject')
                }
                anchor="change-reject-submit"
                reason={rejectReason.trim().length < 3 ? t('adminRulebook.change.reject_reason') : undefined}
                done={
                  change.is_provisional
                    ? t('adminRulebook.change.rejected_undone')
                    : t('adminRulebook.change.rejected_done')
                }
              />
            </Stack>
          ) : null}
        </Stack>
      }
    >
      <Stack gap={12}>
        {change.is_provisional ? (
          <Note state="magenta" title={t('adminRulebook.change.provisional_banner')}>
            <Text size="small">{t('adminRulebook.change.provisional_detail')}</Text>
          </Note>
        ) : change.result === 'loosened' ? (
          <Note state="watch" title={t('adminRulebook.change.loosened_note')} />
        ) : null}

        <Text size="small" tone="dim">
          {`${t('adminRulebook.change.trigger', { trigger: change.trigger })} · ${format.dateTime(change.proposed_at)}`}
        </Text>

        <Table
          label={t('adminRulebook.change.diff_title')}
          rows={change.diff}
          keyOf={(row) => row.field}
          anchorOf={(_row) => `diff-${change.diff.indexOf(_row) + 1}`}
          minWidth={440}
          empty={
            <Text size="small" tone="faint">
              {t('adminRulebook.change.diff_empty')}
            </Text>
          }
          columns={[
            {
              key: 'field',
              head: t('adminRulebook.change.col_field'),
              share: 1.2,
              cell: (row) => (
                <Text size="small" weight={600}>
                  {row.field}
                </Text>
              ),
            },
            {
              key: 'before',
              head: t('adminRulebook.change.col_before'),
              share: 2,
              cell: (row) => (
                <Text size="small">
                  <Del>{formatValue(row.before)}</Del>
                </Text>
              ),
              text: (row) => formatValue(row.before),
            },
            {
              key: 'after',
              head: t('adminRulebook.change.col_after'),
              share: 2,
              cell: (row) => (
                <Text size="small">
                  <Ins>{formatValue(row.after)}</Ins>
                </Text>
              ),
              text: (row) => formatValue(row.after),
            },
          ]}
        />

        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('adminRulebook.change.pages_title')}
          </Text>
          {change.pages_read.length === 0 ? (
            <Text size="small" tone="faint">
              {t('adminRulebook.change.pages_empty')}
            </Text>
          ) : (
            <List label={t('adminRulebook.change.pages_title')}>
              {change.pages_read.map((page, idx) => (
                <ListRow
                  key={`${page.url}-${idx}`}
                  title={page.url}
                  meta={page.read_at === null ? undefined : format.dateTime(page.read_at)}
                  last={idx === change.pages_read.length - 1}
                />
              ))}
            </List>
          )}
        </Col>

        <Row wrap gap={12}>
          <Field label={t('adminRulebook.change.approve_note')}>
            <Input value={note} onChange={setNote} anchor="change-note" />
          </Field>
          <Field label={t('adminRulebook.change.approve_answer')}>
            <Input value={answer} onChange={setAnswer} anchor="change-answer" />
          </Field>
        </Row>
      </Stack>
    </Card>
  );
}

export function ChangeReviewPanel({
  changeId,
  onEdit,
}: {
  changeId: string | null;
  onEdit?: (venue: VenueFull) => void;
}) {
  const { t } = useWords();
  const read = useRead('venue.get', changeId === null ? null : { change_id: changeId }, {
    events: ['venue.provisional', 'venue.changed', 'venue.verified'],
  });

  if (changeId === null) {
    return (
      <Card level={3}>
        <Empty icon="shieldok">{t('adminRulebook.change.none')}</Empty>
      </Card>
    );
  }

  return (
    <Reading read={read}>
      {(data) => {
        const first = data.proposed[0];
        if (first === undefined) {
          return (
            <Card level={3}>
              <Empty icon="shieldok">{t('adminRulebook.change.none')}</Empty>
            </Card>
          );
        }
        return <ChangeReviewBody change={first} venue={data.venue} onEdit={onEdit} />;
      }}
    </Reading>
  );
}

export function VenueDrawer({
  venueId,
  onClose,
  onEdit,
}: {
  venueId: string;
  onClose: () => void;
  onEdit: (venue: VenueFull) => void;
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const read = useRead(
    'venue.get',
    { venue_id: venueId },
    {
      events: ['venue.verified', 'venue.provisional', 'venue.changed', 'venue.check_due', 'venue.unverified'],
    },
  );
  const verify = useAct('venue.verify', {
    refresh: ['venue.list', 'venue.due', 'venue.get'],
  });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';

  return (
    <Drawer
      open
      title={
        read.state === 'ready' && read.data.venue !== null
          ? (read.data.venue.community ?? read.data.venue.name)
          : t('screen.AdminRulebook')
      }
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="venue-drawer"
    >
      {isGone ? (
        <Text>{t('adminRulebook.venue.gone')}</Text>
      ) : (
        <Reading read={read}>
          {(data) => {
            const v = data.venue;
            if (v === null) return <Text>{t('adminRulebook.venue.gone')}</Text>;
            return (
              <Stack gap={16}>
                <Row wrap gap={8}>
                  <ActButton
                    act={verify}
                    input={{ venue_id: v.id }}
                    label={t('adminRulebook.due.verify')}
                    icon="refresh"
                    anchor="drawer-verify"
                    done={t('adminRulebook.due.verify_done', {
                      cost: format.money(data.check_cost_most_micros),
                    })}
                  />
                  <Button
                    label={t('adminRulebook.venue.propose_edit')}
                    icon="edit"
                    anchor="drawer-propose-edit"
                    onPress={() => onEdit(v)}
                  />
                  <Text size="small" tone="faint">
                    {t('adminRulebook.venue.check_cost', {
                      cost: format.money(data.check_cost_most_micros),
                    })}
                  </Text>
                </Row>

                <Facts
                  termWidth={140}
                  items={[
                    {
                      key: 'routes',
                      term: t('adminRulebook.venue.routes'),
                      value: (
                        <Row wrap gap={8}>
                          <RouteMark route={v.post_route} />
                          <RouteMark route={v.reply_route} />
                        </Row>
                      ),
                    },
                    {
                      key: 'tier',
                      term: t('adminRulebook.venue.tier'),
                      value: <TierMark tier={v.text_tier} />,
                    },
                    {
                      key: 'overrides',
                      term: t('adminRulebook.venue.overrides'),
                      value: t('adminRulebook.venue.overrides_summary', {
                        orgs: v.overrides.organizations,
                        routes: v.overrides.routes,
                        tighter: v.overrides.tighter,
                        paused: v.overrides.paused,
                        postsAs: v.overrides.posts_as_you,
                      }),
                    },
                    ...(v.automation_rule === null
                      ? []
                      : [
                          {
                            key: 'auto',
                            term: t('adminRulebook.venue.automation_rule'),
                            value: v.automation_rule,
                          },
                        ]),
                    ...(v.account_risk === null
                      ? []
                      : [
                          { key: 'risk', term: t('adminRulebook.venue.account_risk'), value: v.account_risk },
                        ]),
                    { key: 'works', term: t('adminRulebook.venue.works_there'), value: v.works_there || '—' },
                    {
                      key: 'removed',
                      term: t('adminRulebook.venue.gets_removed'),
                      value: v.gets_removed || '—',
                    },
                  ]}
                />

                {data.proposed.map((p) => (
                  <ChangeReviewBody key={p.id} change={p} venue={v} onEdit={onEdit} />
                ))}

                <Card title={t('adminRulebook.venue.rules_title')} level={4}>
                  {v.rules.length === 0 ? (
                    <Text size="small" tone="faint">
                      {t('adminRulebook.venue.rules_empty')}
                    </Text>
                  ) : (
                    <List label={t('adminRulebook.venue.rules_title')}>
                      {v.rules.map((r, idx) => (
                        <ListRow
                          key={`${idx}-${r.text.slice(0, 12)}`}
                          title={r.text}
                          meta={r.source_url ?? undefined}
                          last={idx === v.rules.length - 1}
                        />
                      ))}
                    </List>
                  )}
                </Card>

                <Card title={t('adminRulebook.venue.reports_title')} level={4}>
                  {data.reports.length === 0 ? (
                    <Text size="small" tone="faint">
                      {t('adminRulebook.venue.reports_empty')}
                    </Text>
                  ) : (
                    <List label={t('adminRulebook.venue.reports_title')}>
                      {data.reports.map((rep, idx) => {
                        const match =
                          read.state === 'ready'
                            ? read.outside.find(
                                (o) =>
                                  o.source === `venue_request:${rep.id}` ||
                                  o.from === `venue_request:${rep.id}`,
                              )
                            : undefined;
                        return (
                          <ListRow
                            key={rep.id}
                            title={rep.url ?? format.dateTime(rep.asked_at)}
                            last={idx === data.reports.length - 1}
                          >
                            {match === undefined ? null : <Outside text={match} short />}
                          </ListRow>
                        );
                      })}
                    </List>
                  )}
                </Card>

                <Card title={t('adminRulebook.venue.checks_title')} level={4}>
                  {data.checks.length === 0 ? (
                    <Text size="small" tone="faint">
                      {t('adminRulebook.venue.checks_empty')}
                    </Text>
                  ) : (
                    <List label={t('adminRulebook.venue.checks_title')}>
                      {data.checks.slice(0, 10).map((chk, idx) => (
                        <ListRow
                          key={chk.id}
                          title={t(resultWords[chk.result])}
                          last={idx === Math.min(data.checks.length, 10) - 1}
                          meta={
                            <Row wrap gap={6}>
                              <Text size="small" tone="dim">
                                {`${chk.trigger} · ${format.dateTime(chk.proposed_at)}`}
                              </Text>
                              <Chip state={resultTone(chk.result)}>{t(resultWords[chk.result])}</Chip>
                            </Row>
                          }
                        />
                      ))}
                    </List>
                  )}
                </Card>
              </Stack>
            );
          }}
        </Reading>
      )}
    </Drawer>
  );
}
