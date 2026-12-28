/** One request: `/approvals/:approval`. Chapter 18a section 8.3. */
import { stateWord } from '@superseo/i18n';
import { ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useCrumbs, useProducts } from '@superseo/screens/shell';
import { WalkEnd } from '@superseo/screens/walk';
import { Button, Chip, MainAside, PageHead, Stack, useAnchorRegistry } from '@superseo/ui';
import { useState } from 'react';
import { AccountHealth, CapsAndDates, MailboxHealth, WhoAsked } from './parts/asked.tsx';
import { Bound } from './parts/bound.tsx';
import { Checks, Overridden } from './parts/checks.tsx';
import { Decide, Ended, noteAnchor, useYes, YesAnswer } from './parts/decide.tsx';
import { AfterYes, SinceAsked } from './parts/next.tsx';
import { readPayload } from './parts/payload.ts';
import { type Request, stateColour } from './parts/request.ts';
import { Shown } from './parts/shown.tsx';
import { StandingFor, Why } from './parts/why.tsx';

const { useRead, useParams, useGo } = screenHooks('ApprovalDetail');

const separator = ' · ';

const isEnded = (request: Request): request is Request & { state: Exclude<Request['state'], 'pending'> } =>
  request.state !== 'pending';

/** The product and the campaign stand between the organization and this page. */
function useRequestCrumbs(request: Request) {
  const go = useGo();
  const products = useProducts();
  const { product, product_id, campaign } = request;
  const key =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === product_id)?.key : undefined;
  useCrumbs(
    product === null || key === undefined || campaign === null
      ? null
      : [{ label: campaign.name, href: go.to('Campaign', { product: key, campaign: campaign.id }) }],
  );
}

function OneRequest({ request }: { request: Request }) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const anchors = useAnchorRegistry();
  const payload = readPayload(request.operation, request.payload);
  const isNewPerson =
    !isEnded(request) && request.waits?.breakpoint === 'new_person' && payload.kind === 'sequence';
  const [selectedPersonIds, setSelectedPersonIds] = useState<readonly string[]>(() =>
    payload.kind === 'sequence' ? payload.people.map(({ person_id }) => person_id) : [],
  );
  const yes = useYes(request, isNewPerson ? selectedPersonIds : undefined);
  useRequestCrumbs(request);
  const { position, asked, expires_at, state, title, product, mailbox_id, account_id } = request;
  const isPending = !isEnded(request);
  const eyebrow = [
    ...(position === null
      ? []
      : [t('approvalDetail.eyebrow.position', { n: position.number, of: position.of })]),
    t('approvalDetail.eyebrow.asked', { at: format.dateTime(asked.at) }),
    ...(expires_at === null || !isPending
      ? []
      : [t('approvalDetail.eyebrow.expires', { at: format.dateTime(expires_at) })]),
  ].join(separator);
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        lead={<Chip state={stateColour[state]}>{stateWord(locale, 'approvals', state)}</Chip>}
        sub={product === null ? undefined : t('approvalDetail.sub', { product: product.name })}
        actions={
          <>
            <Button label={t('approvalDetail.back')} icon="left" kind="ghost" href={go.to('Approvals', {})} />
            {isPending ? (
              <>
                <Button
                  label={t('approvalDetail.send_back.go')}
                  anchor="go-send-back"
                  onPress={() => anchors?.byTestId(noteAnchor)?.focus()}
                />
                <ActButton
                  act={yes.act}
                  input={yes.input}
                  label={yes.label}
                  kind="primary"
                  icon="check"
                  anchor="approve-now"
                  reason={yes.why}
                  elsewhere
                />
              </>
            ) : null}
          </>
        }
      />
      {isPending ? <Overridden request={request} /> : null}
      <YesAnswer yes={yes} />
      {isEnded(request) ? <Ended request={request} /> : <Why request={request} />}
      <StandingFor request={request} />
      <Bound request={request} payload={payload} />
      <MainAside
        aside={
          <Stack>
            <WhoAsked request={request} />
            <CapsAndDates request={request} payload={payload} />
            {mailbox_id === null ? null : <MailboxHealth id={mailbox_id} isPending={isPending} />}
            {account_id === null ? null : <AccountHealth id={account_id} isPending={isPending} />}
            <Checks request={request} />
            <AfterYes request={request} />
            <SinceAsked request={request} />
          </Stack>
        }
      >
        <Stack gap={24}>
          <Shown
            request={request}
            payload={payload}
            {...(isNewPerson
              ? {
                  selectedPersonIds,
                  onTogglePerson: (personId: string, checked: boolean) =>
                    setSelectedPersonIds((prev) =>
                      checked ? [...new Set([...prev, personId])] : prev.filter((id) => id !== personId),
                    ),
                }
              : {})}
          />
          {isPending ? <Decide request={request} yes={yes} /> : null}
        </Stack>
      </MainAside>
    </Stack>
  );
}

function ApprovalDetail() {
  const { t } = useWords();
  const [{ approval, walk }] = useParams();
  const read = useRead('approval.get', { approval_id: approval }, { events: ['approval.*', 'standing.*'] });
  return (
    <Stack gap={24}>
      {read.state === 'ready' ? null : <PageHead title={t('screen.ApprovalDetail')} />}
      <Reading read={read}>{(request) => <OneRequest key={request.id} request={request} />}</Reading>
      <WalkEnd walk={walk} id={approval} />
    </Stack>
  );
}

export default defineScreen('ApprovalDetail', {
  Component: ApprovalDetail,
  title: (t) => t('screen.ApprovalDetail'),
});
