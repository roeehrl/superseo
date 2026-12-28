/** Top decision cards: waiting sequences, paused-itself sequences, proposed email_first standing approvals. */
import { stateWord } from '@superseo/i18n';
import { FaultNote, NotRefreshed, RefusalNote } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, useStandingName } from '@superseo/screens/records';
import { Button, Card, Cols, Grow, Row, Stack, Tag, Text, UrgencyChip } from '@superseo/ui';
import type { Sequence, StandingItem } from './shared.ts';

const { useGo } = screenHooks('Sequences');

function standingMatchesSequence(standing: StandingItem, seq: Sequence): boolean {
  if (seq.release?.standing_approval?.id === standing.id) return true;
  if (standing.product_id !== seq.product_id) return false;
  if (seq.mailbox !== null && standing.mailbox_id !== seq.mailbox.id) return false;
  if (standing.scope.lead_kind !== undefined && standing.scope.lead_kind !== seq.lead_kind) return false;
  if (standing.scope.audience_rule !== undefined) {
    if (seq.audience === null || standing.scope.audience_rule.audience_id !== seq.audience.id) return false;
  }
  return true;
}

export function DecisionCards({
  waiting,
  pausedItself,
  proposedStanding,
  standingsRead,
}: {
  waiting: readonly Sequence[];
  pausedItself: readonly Sequence[];
  proposedStanding: readonly StandingItem[];
  standingsRead: ReadPages<DataOf<'main', 'standing.list'>>;
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const standingName = useStandingName();

  // Proposed email_first standing approvals already linked from a waiting sequence card.
  const linkedStandingIds = new Set(
    waiting.flatMap((seq) => {
      const ids: string[] = [];
      if (seq.release?.standing_approval) ids.push(seq.release.standing_approval.id);
      const matching = proposedStanding.find((one) => standingMatchesSequence(one, seq));
      if (matching) ids.push(matching.id);
      return ids;
    }),
  );
  const unlinkedStanding = proposedStanding.filter((one) => !linkedStandingIds.has(one.id));

  const standingIssue =
    standingsRead.state === 'refused' && standingsRead.refusal !== null ? (
      <RefusalNote refusal={standingsRead.refusal} />
    ) : standingsRead.state === 'failed' && standingsRead.fault !== null ? (
      <FaultNote fault={standingsRead.fault} onRetry={standingsRead.retry} />
    ) : (
      <NotRefreshed read={standingsRead} />
    );

  if (
    waiting.length === 0 &&
    pausedItself.length === 0 &&
    unlinkedStanding.length === 0 &&
    standingsRead.state !== 'refused' &&
    standingsRead.state !== 'failed' &&
    standingsRead.notRefreshed === null
  ) {
    return null;
  }

  return (
    <Stack gap={16}>
      {standingIssue}
      {waiting.length === 0 && pausedItself.length === 0 && unlinkedStanding.length === 0 ? null : (
        <Cols min={340} gap={16}>
          {waiting.map((seq) => {
            const release = seq.release;
            const matchingStanding =
              proposedStanding.find((one) => standingMatchesSequence(one, seq)) ?? null;
            return (
              <Card key={seq.id} edge="magenta" label={seq.name} anchor={`sequence-${seq.id}`}>
                <Stack gap={12}>
                  <Row wrap gap={8}>
                    <UrgencyChip urgency="needs_you">{t('sequences.decision.waiting_chip')}</UrgencyChip>
                    <Grow />
                    {release?.expires_at ? (
                      <Text size="tiny" face="mono" tone="faint">
                        {t('sequences.decision.expires', { day: format.day(release.expires_at) })}
                      </Text>
                    ) : null}
                  </Row>
                  <Stack gap={4}>
                    <Text size="body" weight={600}>
                      {seq.name}
                    </Text>
                    <Text size="small" tone="dim">
                      {t('sequences.decision.detail', {
                        people: t('sequences.decision.people', { count: seq.people.all }),
                        steps: t('sequences.decision.steps', { count: seq.steps }),
                        cap: format.number(seq.cap_per_day),
                        mailbox: seq.mailbox?.address ?? t('sequences.table.no_mailbox'),
                      })}
                    </Text>
                    {release ? (
                      <Text size="small" tone="dim">
                        {t('sequences.decision.asked_by', {
                          actor: release.asked.by?.name ?? t('sequences.decision.unknown_actor'),
                          at: format.dateTime(release.asked.at),
                        })}
                        {seq.not_before
                          ? ` ${t('sequences.decision.starts', { day: format.day(seq.not_before) })}`
                          : ''}
                      </Text>
                    ) : null}
                    {seq.audience ? (
                      <Text size="tiny" tone="faint">
                        {seq.audience.name}
                      </Text>
                    ) : null}
                  </Stack>
                  <Row wrap gap={8}>
                    {release ? (
                      <Button
                        label={t('sequences.decision.read_exact')}
                        kind="ink"
                        icon="arrow"
                        href={go.to('ApprovalDetail', { approval: release.approval_id })}
                        anchor={`review-sequence-${seq.id}`}
                      />
                    ) : (
                      <Button
                        label={t('sequences.open')}
                        kind="ink"
                        href={go.to('SequenceDetail', { sequence: seq.id })}
                        anchor={`open-waiting-${seq.id}`}
                      />
                    )}
                    {matchingStanding ? (
                      <Button
                        label={t('sequences.decision.or_standing', {
                          day: format.day(matchingStanding.ends_at),
                        })}
                        href={go.to('StandingApprovalDetail', { standing: matchingStanding.id })}
                        anchor={`standing-${matchingStanding.id}`}
                      />
                    ) : null}
                    {release ? (
                      <Tag>{t('sequences.decision.fingerprint', { fingerprint: release.fingerprint })}</Tag>
                    ) : null}
                  </Row>
                </Stack>
              </Card>
            );
          })}

          {pausedItself.map((seq) => (
            <Card key={seq.id} edge="foul" label={seq.name} anchor={`sequence-${seq.id}`}>
              <Stack gap={12}>
                <Row wrap gap={8}>
                  <UrgencyChip urgency="stop">{stateWord(locale, 'sequences', seq.state)}</UrgencyChip>
                  <Grow />
                  <Text size="tiny" face="mono" tone="faint">
                    {format.dateTime(seq.state_since)}
                  </Text>
                </Row>
                <Stack gap={4}>
                  <Text size="body" weight={600}>
                    {seq.name}
                  </Text>
                  <Text size="small" tone="dim">
                    {seq.state_reason ?? t('sequences.decision.paused_body')}
                  </Text>
                  <Text size="tiny" tone="faint">
                    {t('sequences.decision.owner_rule')}
                  </Text>
                </Stack>
                <Row wrap gap={8}>
                  <Button
                    label={t('sequences.decision.see_why')}
                    href={go.to('Mailboxes', seq.mailbox ? { mailbox: seq.mailbox.id } : {})}
                    anchor={`see-why-${seq.id}`}
                  />
                  <Button
                    label={t('sequences.open')}
                    kind="ghost"
                    href={go.to('SequenceDetail', { sequence: seq.id })}
                  />
                </Row>
              </Stack>
            </Card>
          ))}

          {unlinkedStanding.map((standing) => (
            <Card
              key={standing.id}
              edge="magenta"
              label={standingName(standing)}
              anchor={`standing-${standing.id}`}
            >
              <Stack gap={12}>
                <Row wrap gap={8}>
                  <UrgencyChip urgency="needs_you">{t('sequences.decision.standing_chip')}</UrgencyChip>
                  <Grow />
                  <Text size="tiny" face="mono" tone="faint">
                    {t('sequences.decision.standing_ends', { day: format.day(standing.ends_at) })}
                  </Text>
                </Row>
                <Stack gap={4}>
                  <Text size="body" weight={600}>
                    {standingName(standing)}
                  </Text>
                  <Text size="small" tone="dim">
                    {standing.sentence}
                  </Text>
                  <Row wrap gap={8}>
                    {standing.caps.per_day !== null ? (
                      <Tag>
                        {t('sequences.decision.standing_caps', {
                          cap: format.number(standing.caps.per_day),
                        })}
                      </Tag>
                    ) : null}
                    {standing.caps.per_week !== null ? (
                      <Tag>
                        {t('sequences.decision.standing_caps_week', {
                          cap: format.number(standing.caps.per_week),
                        })}
                      </Tag>
                    ) : null}
                    {standing.proposed.by ? <ActorName actor={standing.proposed.by} /> : null}
                  </Row>
                </Stack>
                <Row wrap gap={8}>
                  <Button
                    label={t('sequences.decision.standing_action')}
                    kind="ink"
                    href={go.to('StandingApprovalDetail', { standing: standing.id })}
                    anchor={`open-standing-${standing.id}`}
                  />
                </Row>
              </Stack>
            </Card>
          ))}
        </Cols>
      )}
    </Stack>
  );
}
