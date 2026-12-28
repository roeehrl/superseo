/** One request that waits: exactly what would go out, or its first part with the counts of the rest. 18a section 8.2. */
import { ActButton } from '@superseo/screens/answer';
import type { Act } from '@superseo/screens/data';
import { type DataOf, type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { ActorName, RouteMark, TierMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import {
  Button,
  Card,
  Chip,
  Cols,
  Facts,
  Field,
  Link,
  Mono,
  Note,
  ProductDot,
  productColor,
  Row,
  Stack,
  Text,
  Textarea,
  useTheme,
} from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { type Proposal, ProposeFields, proposalOf, useMade } from '../../ApprovalDetail/parts/propose.tsx';
import { LeaveUntil } from '../../StandingApprovals/parts/leave.tsx';
import { type Listed, refresh } from './request.ts';
import { Start } from './start.tsx';

const { useRead, useForm, useGo } = screenHooks('Approvals');

const more = ' …';

type Standing = DataOf<'main', 'standing.list'>['items'][number];
type Draft = DataOf<'main', 'draft.list'>['items'][number];

/** Why no standing approval let it go, in one line. */
function WhyLine({ request }: { request: Listed }) {
  const { t } = useWords();
  const { waits, second_reader } = request;
  if (waits === null) return null;
  const says = waits.because === 'never_standing' ? t('approvals.card.never_standing') : waits.says;
  return (
    <Stack gap={2}>
      <Text anchor={`why-${request.id}`} size="small">
        {t('approvals.card.why', { says })}
      </Text>
      {waits.because === 'second_reader' && second_reader?.reason != null ? (
        <Text size="small" tone="dim">
          {second_reader.reason}
        </Text>
      ) : null}
      {waits.held_under === null ? null : (
        <Text size="small" tone="dim">
          {t('approvals.card.held_under', { standing: waits.held_under.sentence })}
        </Text>
      )}
    </Stack>
  );
}

function ProposeHere({ request, proposal }: { request: Listed; proposal: Proposal }) {
  const { t } = useWords();
  const go = useGo();
  const [isOpen, setOpen] = useState(false);
  const form = useForm('standing.propose', {
    record: request.id,
    initial: proposal,
    refresh: ['standing.list', 'approval.list'],
  });
  useMade(form, (standing) => go('StandingApprovalDetail', { standing, approval: request.id }));
  return (
    <Note
      icon="compass"
      title={t('approvals.standing.offer')}
      actions={
        isOpen ? null : (
          <Button
            label={t('approvals.standing.propose')}
            name={t('approvals.standing.propose_for', { title: request.title })}
            size="small"
            anchor={`offer-${request.id}`}
            onPress={() => setOpen(true)}
          />
        )
      }
    >
      {isOpen ? (
        <ProposeFields
          form={form}
          words={{
            day: t('approvals.standing.day'),
            week: t('approvals.standing.week'),
            money: t('approvals.standing.money'),
            money_about: t('approvals.standing.money_about'),
            reason: t('approvals.standing.reason'),
            propose: t('approvals.standing.propose'),
            incomplete: t('approvals.standing.incomplete'),
          }}
        />
      ) : null}
    </Note>
  );
}

/** The proposed standing approval that would cover it, or the offer to propose one. */
function StandingLine({ request, proposed }: { request: Listed; proposed: readonly Standing[] }) {
  const { t, format } = useWords();
  const go = useGo();
  const { proposed_standing: standing } = request;
  const proposal = proposalOf(request);
  if (standing === null)
    return proposal === null ? null : <ProposeHere request={request} proposal={proposal} />;
  const whole = proposed.find(({ id }) => id === standing.id);
  return (
    <Note
      state="sea"
      icon="compass"
      title={t('approvals.standing.proposed')}
      anchor={`proposed-${request.id}`}
      actions={
        <Button
          label={t('approvals.standing.open')}
          name={t('approvals.standing.open_for', { title: request.title })}
          size="small"
          href={go.to('StandingApprovalDetail', { standing: standing.id, approval: request.id })}
        />
      }
    >
      <Stack gap={4}>
        <Text size="small">{standing.sentence}</Text>
        {whole === undefined ? null : (
          <Text size="small" tone="dim">
            {t('approvals.standing.until', { day: format.day(whole.ends_at) })}
          </Text>
        )}
      </Stack>
    </Note>
  );
}

/** A version after the one that is bound. The request stays for its own. */
function NewerLine({ request, draft }: { request: Listed; draft: Draft | undefined }) {
  const { t } = useWords();
  const { newer_version: newer, draft_version } = request;
  if (newer === null) return null;
  const isFlagged = draft?.version_id === newer.id && draft.check_state === 'flagged';
  return (
    <Note state="watch" icon="edit" title={t('approvals.card.newer', { version: newer.version })}>
      <Text size="small">
        {t(isFlagged ? 'approvals.card.newer_flagged' : 'approvals.card.newer_stays', {
          version: draft_version ?? 0,
        })}
      </Text>
    </Note>
  );
}

function SendBack({ request, onDone }: { request: Listed; onDone: () => void }) {
  const { t } = useWords();
  const form = useForm('approval.send_back', {
    record: request.id,
    initial: { approval_id: request.id, note: '' },
    refresh: [...refresh],
    onDone,
  });
  const note = form.field('note');
  const isReady = (note.value ?? '').trim().length >= 3;
  return (
    <Stack gap={8}>
      <Field label={t('approvals.send_back.note')} hint={t('approvals.send_back.about')} error={note.error}>
        <Textarea
          value={note.value ?? ''}
          onChange={note.onChange}
          rows={3}
          maxLength={1000}
          anchor={`note-${request.id}`}
        />
      </Field>
      <ActButton
        form={form}
        label={t('approvals.send_back.act')}
        kind="ink"
        anchor={`send-back-${request.id}`}
        disabled={!isReady}
        reason={isReady ? undefined : t('approvals.send_back.needs_note')}
      />
    </Stack>
  );
}

const kinds = {
  person: 'approvals.asked.person',
  person_agent: 'approvals.asked.person_agent',
  platform_agent: 'approvals.asked.platform_agent',
  job: 'approvals.asked.job',
} as const satisfies Record<Listed['asked']['kind'], string>;

export interface CardProps {
  readonly request: Listed;
  /** Its product among all of them, whose place is its colour. */
  readonly product: Product | undefined;
  readonly proposed: readonly Standing[];
  readonly draft: Draft | undefined;
  readonly give: Act<unknown, InputOf<'main', 'approval.give'>>;
  readonly withdraw: Act<unknown, InputOf<'main', 'approval.cancel'>>;
  readonly snooze: Act<unknown, InputOf<'main', 'notification.snooze'>>;
  readonly onSentBack: (request: Listed) => void;
}

export function RequestCard({
  request,
  product,
  proposed,
  draft,
  give,
  withdraw,
  snooze,
  onSentBack,
}: CardProps) {
  const { t, format } = useWords();
  const { colors } = useTheme();
  const go = useGo();
  const [isSending, setSending] = useState(false);
  const read = useRead('approval.get', { approval_id: request.id }, { events: ['approval.*', 'pause.*'] });
  const { id, title, asked, expires_at, may_approve: may, checks, second_reader: reader } = request;
  const full = read.state === 'ready' ? read.data : null;
  const reason = may?.allowed === false ? (may.why ?? undefined) : undefined;
  const from =
    request.account !== null
      ? { term: t('approvals.card.account'), value: request.account.label || request.account.handle }
      : request.mailbox !== null
        ? { term: t('approvals.card.mailbox'), value: request.mailbox.address }
        : null;
  const facts = [
    {
      key: 'by',
      term: t('approvals.card.asked_by'),
      value:
        asked.by === null ? (
          t(kinds[asked.kind])
        ) : (
          <ActorName actor={asked.by} isAgent={asked.kind === 'platform_agent'} />
        ),
    },
    { key: 'at', term: t('approvals.card.asked_at'), value: format.dateTime(asked.at) },
    ...(from === null ? [] : [{ key: 'from', ...from }]),
    ...(request.place === null
      ? []
      : [{ key: 'place', term: t('approvals.card.place'), value: request.place.name }]),
    ...(full?.after_yes == null
      ? []
      : [
          {
            key: 'leaves',
            term: t('approvals.card.leaves'),
            value: format.dateTime(full.after_yes.leaves_at),
          },
        ]),
    ...(request.sends.total <= 1
      ? []
      : [{ key: 'sends', term: t('approvals.card.sends'), value: format.number(request.sends.total) }]),
    {
      key: 'fingerprint',
      term: t('approvals.card.fingerprint'),
      value: (
        <Mono size="small">
          {request.fingerprint}
          {more}
        </Mono>
      ),
    },
  ];
  return (
    <Card
      title={title}
      level={2}
      edge="magenta"
      anchor={`approval-${id}`}
      actions={
        <Stack gap={2}>
          <Chip state="magenta">{t('approvals.card.waits')}</Chip>
          {expires_at === null ? null : (
            <Mono size="tiny" tone="faint">
              {t('approvals.card.expires', { at: format.day(expires_at) })}
            </Mono>
          )}
        </Stack>
      }
      footer={
        <Row wrap gap={12} justify="spread" grow>
          <Row wrap gap={8} align="center">
            {checks === null || checks.of <= 0 ? null : (
              <Row gap={2} align="center" aria-hidden>
                {Array.from({ length: Math.min(8, checks.of) }, (_, index) => {
                  const passed = index < checks.passed;
                  return (
                    <View
                      key={index}
                      style={{
                        width: 10,
                        height: 6,
                        borderRadius: 2,
                        backgroundColor: passed ? colors.fair : colors.foul,
                      }}
                    />
                  );
                })}
              </Row>
            )}
            <Text size="small" tone="dim">
              {checks === null
                ? t(
                    request.record?.kind === 'sequence'
                      ? 'approvals.card.emails_checked'
                      : 'approvals.card.no_checks',
                  )
                : t(reader?.said === 'agreed' ? 'approvals.card.checks_reader' : 'approvals.card.checks', {
                    passed: checks.passed,
                    of: checks.of,
                  })}
            </Text>
          </Row>
          <Row wrap gap={8} align="start">
            <Button
              label={t('approvals.card.open')}
              name={t('approvals.card.open_one', { title })}
              kind="ghost"
              href={go.to('ApprovalDetail', { approval: id })}
              anchor={`open-${id}`}
            />
            <ActButton
              act={withdraw}
              input={{ approval_id: id }}
              label={t('approvals.withdraw')}
              name={t('approvals.withdraw_one', { title })}
              kind="ghost"
              anchor={`withdraw-${id}`}
              elsewhere
            />
            <Button
              label={t('approvals.send_back.go')}
              name={t('approvals.send_back.go_one', { title })}
              expanded={isSending}
              disabled={reason !== undefined}
              onPress={() => setSending(!isSending)}
              anchor={`go-send-back-${id}`}
            />
            <ActButton
              act={give}
              input={{ approval_id: id, fingerprint: request.payload_hash }}
              label={t(request.proposed_standing === null ? 'approvals.approve' : 'approvals.approve_only')}
              name={t(
                request.proposed_standing === null ? 'approvals.approve_one' : 'approvals.approve_only_one',
                { title },
              )}
              kind="ink"
              icon="check"
              anchor={`approve-${id}`}
              reason={reason}
              elsewhere
            />
          </Row>
        </Row>
      }
    >
      <Stack gap={12}>
        <Row wrap gap={8}>
          {product === undefined ? null : <ProductDot color={productColor(product.place)} />}
          {request.product === null ? null : (
            <Text size="small" weight={600}>
              {request.product.name}
            </Text>
          )}
          {request.campaign === null ? null : product === undefined ? (
            <Text size="small" tone="dim">
              {request.campaign.name}
            </Text>
          ) : (
            <Link
              size="small"
              href={go.to('Campaign', { product: product.key, campaign: request.campaign.id })}
            >
              {request.campaign.name}
            </Link>
          )}
          {request.route === null ? null : <RouteMark route={request.route} />}
          {request.text_tier === null ? null : <TierMark tier={request.text_tier} />}
        </Row>
        <WhyLine request={request} />
        <Cols min={280}>
          <Start request={request} read={read} />
          <Facts items={facts} termWidth={96} />
        </Cols>
        {full?.after_yes?.paused == null ? null : (
          <Note state="watch" icon="pause" title={full.after_yes.paused} />
        )}
        <NewerLine request={request} draft={draft} />
        {asked.kind === 'person_agent' && full !== null ? (
          <Note icon="bot" title={t('approvals.agent.got', { status: full.answer.status })}>
            <Stack gap={6}>
              <Text size="small">{t('approvals.agent.cannot')}</Text>
              <Mono size="tiny" tone="dim">
                {t('approvals.agent.response', {
                  tool: 'superseo_request',
                  status: full.answer.status,
                })}
              </Mono>
            </Stack>
          </Note>
        ) : null}
        <StandingLine request={request} proposed={proposed} />
        {request.notice === null && request.left_until === null ? null : (
          <LeaveUntil
            id={id}
            notice={request.notice}
            leftUntil={request.left_until}
            title={title}
            snooze={snooze}
            showHint={false}
            words={{
              open: t('approvals.leave.open'),
              open_of: t('approvals.leave.open_of', { title }),
              end: t('approvals.leave.end'),
              end_of: t('approvals.leave.end_of', { title }),
              day: t('approvals.leave.day'),
              about: t('approvals.leave.about'),
              needs_day: t('approvals.leave.needs_day'),
              send: t('approvals.leave.do'),
              done: (day) => t('approvals.leave.done', { day }),
              ended: t('approvals.leave.ended'),
              hint: t('approvals.leave.hint'),
            }}
          />
        )}
        <Row wrap gap={16}>
          {request.draft_id === null ? null : (
            <Link size="small" href={go.to('Draft', { draft: request.draft_id, walk: 'approvals' })}>
              {t('approvals.card.draft')}
            </Link>
          )}
          {request.record?.kind === 'store_experiment' && product !== undefined ? (
            <Link size="small" href={go.to('ProductStores', { product: product.key })}>
              {t('approvals.card.stores')}
            </Link>
          ) : null}
          {request.record?.kind === 'mail_thread' ? (
            <Link size="small" href={go.to('Inbox', { thread: request.record.id })}>
              {t('approvals.card.thread')}
            </Link>
          ) : null}
        </Row>
        {isSending ? <SendBack request={request} onDone={() => onSentBack(request)} /> : null}
      </Stack>
    </Card>
  );
}
