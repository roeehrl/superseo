/** What stands where the buttons were once a request is decided. Chapter 18b section 6.2, "States". */
import { stateWord } from '@superseo/i18n';
import { screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { Card, Chip, Col, Facts, Link, Mono, Note, Row, Stack, Text } from '@superseo/ui';
import { type Request, stateColour } from './request.ts';

const { useGo } = screenHooks('PhoneApproval');

const about = {
  approved: 'phoneApproval.ended.approved',
  used: 'phoneApproval.ended.used',
  sent_back: 'phoneApproval.ended.sent_back',
  expired: 'phoneApproval.ended.expired',
  cancelled: 'phoneApproval.ended.cancelled',
  void: 'phoneApproval.ended.void',
} as const satisfies Record<Exclude<Request['state'], 'pending'>, string>;

const channels = {
  app: 'phoneApproval.ended.by_app',
  phone: 'phoneApproval.ended.by_phone',
  approval_page: 'phoneApproval.ended.by_page',
} as const satisfies Record<NonNullable<Request['decided']>['channel'], string>;

function useFacts({ state, decided, used_at, cancelled, expired_at, voided }: Request) {
  const { t, format } = useWords();
  const nobody = t('phoneApproval.somebody');
  return [
    ...(decided === null
      ? []
      : [
          {
            key: 'decided',
            term: t(state === 'sent_back' ? 'phoneApproval.ended.sent_back' : 'phoneApproval.ended.decided'),
            value: t(channels[decided.channel], {
              name: decided.by?.name ?? nobody,
              at: format.dateTime(decided.at),
            }),
          },
        ]),
    ...(used_at === null
      ? []
      : [{ key: 'used', term: t('phoneApproval.ended.went'), value: format.dateTime(used_at) }]),
    ...(cancelled === null
      ? []
      : [
          {
            key: 'cancelled',
            term: t('phoneApproval.ended.withdrawn'),
            value: t('phoneApproval.ended.withdrawn_by', {
              name: cancelled.by?.name ?? t('phoneApproval.platform'),
              at: format.dateTime(cancelled.at),
            }),
          },
          { key: 'reason', term: t('phoneApproval.ended.reason'), value: cancelled.reason },
        ]),
    ...(expired_at === null
      ? []
      : [{ key: 'expired', term: t('phoneApproval.ended.at'), value: format.dateTime(expired_at) }]),
    ...(voided === null
      ? []
      : [{ key: 'void', term: t('phoneApproval.ended.stopped'), value: format.dateTime(voided.at) }]),
  ];
}

export function Ended({ request }: { request: Request & { state: Exclude<Request['state'], 'pending'> } }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const facts = useFacts(request);
  const {
    state,
    standing_approval: standing,
    decided,
    decision_note,
    refused,
    placement,
    cancelled,
  } = request;
  const note = decision_note ?? decided?.note ?? null;
  return (
    <Card title={t(about[state])} level={2} anchor="ended">
      <Stack gap={12}>
        <Row>
          <Chip state={stateColour[state]}>{stateWord(locale, 'approvals', state)}</Chip>
        </Row>
        {standing === null || decided !== null ? null : (
          <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} anchor="went-out" />
        )}
        {state === 'expired' ? <Text size="small">{t('phoneApproval.ended.expired_about')}</Text> : null}
        {state === 'void' ? <Text size="small">{t('phoneApproval.ended.void_about')}</Text> : null}
        {facts.length === 0 ? null : <Facts items={facts} termWidth={96} />}
        {note === null ? null : (
          <Col gap={2}>
            <Text size="small" tone="faint">
              {t('phoneApproval.ended.note')}
            </Text>
            <Text>{note}</Text>
          </Col>
        )}
        {placement === null ? null : (
          <Col gap={2} anchor="placement">
            <Mono size="small">{placement.url}</Mono>
            <Text size="small" tone="dim">
              {t('phoneApproval.ended.posted', { at: format.dateTime(placement.posted_at) })}
            </Text>
          </Col>
        )}
        {refused === null ? null : (
          <Note
            state="foul"
            title={t('phoneApproval.ended.refused', { at: format.dateTime(refused.at) })}
            anchor="refused"
          >
            {refused.reason === null ? null : <Text size="small">{refused.reason}</Text>}
          </Note>
        )}
        {cancelled === null || cancelled.replaced_by_id === null ? null : (
          <Link href={go.to('PhoneApproval', { approval: cancelled.replaced_by_id })}>
            {t('phoneApproval.ended.replaced')}
          </Link>
        )}
      </Stack>
    </Card>
  );
}
