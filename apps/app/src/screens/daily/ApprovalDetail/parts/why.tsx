/** Why a request waits for a person, and what would let the next one like it go by itself. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { HeldForYou, RecordLink } from '@superseo/screens/records';
import { Button, Card, Col, Link, Note, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Proposal, ProposeFields, proposalOf, useMade } from './propose.tsx';
import type { Request } from './request.ts';

const { useReadPages, useForm, useGo } = screenHooks('ApprovalDetail');

const separator = ' · ';

/** The one sentence, and the standing approval that had it in its scope and held it back. */
export function Why({ request }: { request: Request }) {
  const { t } = useWords();
  const { waits, asked, second_reader } = request;
  if (waits === null) return null;
  const { held_under: held } = waits;
  const says = waits.because === 'never_standing' ? t('approvalDetail.why.never_standing') : waits.says;
  return (
    <Card title={t('approvalDetail.why.title')} level={2} anchor="why" edge="magenta">
      <Stack gap={12}>
        {held === null ? <Text>{says}</Text> : <HeldForYou why={says} />}
        {held === null ? null : (
          <Row wrap gap={8}>
            <Text size="small" tone="dim">
              {t('approvalDetail.why.held_under')}
            </Text>
            <RecordLink kind="standing_approvals" id={held.id}>
              {held.sentence}
            </RecordLink>
          </Row>
        )}
        {waits.because === 'second_reader' && second_reader?.reason != null ? (
          <Text size="small" tone="dim">
            {second_reader.reason}
          </Text>
        ) : null}
        {asked.note === null ? null : (
          <Col gap={4}>
            <Text size="small" tone="faint">
              {t('approvalDetail.why.their_words')}
            </Text>
            <Text size="small">{asked.note}</Text>
          </Col>
        )}
      </Stack>
    </Card>
  );
}

/** The one that is proposed for requests like this. It is given on its own page, never here. */
function Proposed({
  request,
  standing,
}: {
  request: Request;
  standing: NonNullable<Request['proposed_standing']>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const { product_id } = request;
  const list = useReadPages(
    'standing.list',
    {
      states: ['proposed'],
      kinds: [standing.kind],
      ...(product_id === null ? {} : { product_id }),
      limit: 50,
    },
    { events: ['standing.*'] },
  );
  useEveryPage(list);
  const whole = list.items.find(({ id }) => id === standing.id);
  return (
    <Note
      state="sea"
      icon="compass"
      title={t('approvalDetail.standing.proposed')}
      anchor="proposed-standing"
      actions={
        <Button
          label={t('approvalDetail.standing.open')}
          anchor="open-standing"
          href={go.to('StandingApprovalDetail', { standing: standing.id, approval: request.id })}
        />
      }
    >
      <Stack gap={4}>
        <Text>{standing.sentence}</Text>
        <ListReading read={list} empty={null}>
          {() =>
            whole === undefined ? null : (
              <Text size="small" tone="dim">
                {[
                  ...(whole.caps.per_day === null
                    ? []
                    : [t('approvalDetail.standing.per_day', { count: whole.caps.per_day })]),
                  ...(whole.caps.per_week === null
                    ? []
                    : [t('approvalDetail.standing.per_week', { count: whole.caps.per_week })]),
                  t('approvalDetail.standing.until', { day: format.day(whole.ends_at) }),
                  t('approvalDetail.standing.budget', { amount: format.money(whole.budget_cents * 10_000) }),
                ].join(separator)}
              </Text>
            )
          }
        </ListReading>
        <Text size="small" tone="dim">
          {t('approvalDetail.standing.only_this')}
        </Text>
      </Stack>
    </Note>
  );
}

function ProposeForm({ request, proposal }: { request: Request; proposal: Proposal }) {
  const { t } = useWords();
  const go = useGo();
  const [isOpen, setOpen] = useState(false);
  const form = useForm('standing.propose', {
    record: request.id,
    initial: proposal,
    refresh: ['standing.list', 'approval.get'],
  });
  useMade(form, (standing) => go('StandingApprovalDetail', { standing, approval: request.id }));
  return (
    <Note
      icon="compass"
      title={t('approvalDetail.standing.offer')}
      anchor="offer-standing"
      actions={
        isOpen ? null : (
          <Button
            label={t('approvalDetail.standing.propose')}
            anchor="offer-propose"
            onPress={() => setOpen(true)}
          />
        )
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('approvalDetail.standing.offer_about')}
        </Text>
        {isOpen ? (
          <ProposeFields
            form={form}
            words={{
              day: t('approvalDetail.standing.day'),
              week: t('approvalDetail.standing.week'),
              money: t('approvalDetail.standing.money'),
              money_about: t('approvalDetail.standing.money_about'),
              reason: t('approvalDetail.standing.reason'),
              propose: t('approvalDetail.standing.propose'),
              incomplete: t('approvalDetail.standing.incomplete'),
            }}
          />
        ) : null}
      </Stack>
    </Note>
  );
}

/** What is proposed for requests like this, or the offer to propose it. Nothing for a kind that always waits. */
export function StandingFor({ request }: { request: Request }) {
  const { t } = useWords();
  const go = useGo();
  const { proposed_standing: proposed, standing_kind: kind, waits } = request;
  const proposal = proposalOf(request);
  if (request.state !== 'pending') return null;
  if (proposed !== null) return <Proposed request={request} standing={proposed} />;
  if (kind === null || waits?.because !== 'no_standing') return null;
  if (proposal !== null) return <ProposeForm request={request} proposal={proposal} />;
  return (
    <Note icon="compass" title={t('approvalDetail.standing.offer')} anchor="offer-standing">
      <Stack gap={4}>
        <Text size="small" tone="dim">
          {t('approvalDetail.standing.offer_there')}
        </Text>
        <Link href={go.to('StandingApprovals', { state: 'proposed' })}>{t('screen.StandingApprovals')}</Link>
      </Stack>
    </Note>
  );
}
