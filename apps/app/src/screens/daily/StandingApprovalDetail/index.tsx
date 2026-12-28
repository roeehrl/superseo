/** One standing approval: `/standing/<id>`. Chapter 18a section 8.11, chapter 28 section 2. */
import { standingKindWord, stateWord } from '@superseo/i18n';
import { ActAnswer, Reading, RefusalNote } from '@superseo/screens/answer';
import type { OutsideTexts } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Cols, Link, PageHead, Row, Stack, type State } from '@superseo/ui';
import { ProposeAgain } from './parts/again.tsx';
import { AfterGiveRequest, Give, useGive, Work } from './parts/answer.tsx';
import { Asked, Fingerprint } from './parts/asked.tsx';
import { CapsAndEnd } from './parts/caps.tsx';
import { type Detail, isOver, slash } from './parts/detail.ts';
import { Examples } from './parts/examples.tsx';
import { History } from './parts/history.tsx';
import { LeftUnder } from './parts/left.tsx';
import { Previewed, usePreview } from './parts/preview.tsx';
import { Never, Trips } from './parts/rules.tsx';
import { Scope } from './parts/scope.tsx';
import { Status } from './parts/status.tsx';

const { useRead, useParams, useGo } = screenHooks('StandingApprovalDetail');

const chipStates = {
  proposed: 'magenta',
  active: 'sea',
  paused: 'foul',
  ended: 'plain',
  declined: 'plain',
} as const satisfies Record<Detail['state'], State>;

const subWords = {
  proposed: 'standingApprovalDetail.sub.proposed',
  active: 'standingApprovalDetail.sub.active',
  paused: 'standingApprovalDetail.sub.paused',
  ended: 'standingApprovalDetail.sub.over',
  declined: 'standingApprovalDetail.sub.over',
} as const satisfies Record<Detail['state'], string>;

function useTitle(detail: Detail | null): string {
  const { t, format, locale } = useWords();
  if (detail === null) return t('screen.StandingApprovalDetail');
  const said = {
    kind: standingKindWord(locale, detail.kind),
    product: detail.product?.name ?? t('standingApprovalDetail.title.no_product'),
    day: format.day(detail.ends_at),
  };
  return detail.place === null
    ? t('standingApprovalDetail.title.anywhere', said)
    : t('standingApprovalDetail.title.place', { ...said, place: detail.place.name });
}

function useEyebrow(detail: Detail | null): string | undefined {
  const { t, format } = useWords();
  if (detail === null) return undefined;
  const { proposed, given_at, given_by } = detail;
  const at = format.dateTime(proposed.at);
  return [
    proposed.by === null
      ? t('standingApprovalDetail.eyebrow.proposed', { at })
      : t('standingApprovalDetail.eyebrow.proposed_by', { at, name: proposed.by.name }),
    ...(given_at === null
      ? []
      : [
          given_by === null
            ? t('standingApprovalDetail.eyebrow.given', { at: format.dateTime(given_at) })
            : t('standingApprovalDetail.eyebrow.given_by', {
                at: format.dateTime(given_at),
                name: given_by.name,
              }),
        ]),
  ].join(slash);
}

function Whole({ detail, outside }: { detail: Detail; outside: OutsideTexts }) {
  const { t, format } = useWords();
  const [{ approval }] = useParams();
  const preview = usePreview(detail);
  // It lives on the page and not in its card, which goes when the answer is yes.
  const give = useGive();
  const day = format.day(detail.ends_at);
  const label = t('standingApprovalDetail.give.give', { day });
  const isGiven = detail.state !== 'proposed' && !isOver(detail);
  return (
    <Stack gap={24}>
      <Status detail={detail} />
      {give.now.state === 'ok' ? (
        <ActAnswer act={give} label={label} done={t('standingApprovalDetail.give.given', { day })} />
      ) : null}
      {approval !== null && detail.state !== 'proposed' ? (
        <AfterGiveRequest detail={detail} id={approval} />
      ) : null}
      {isGiven ? <Work detail={detail} /> : null}
      {isOver(detail) ? (
        <Row>
          <ProposeAgain detail={detail} />
        </Row>
      ) : null}
      <Scope detail={detail} />
      <Previewed preview={preview} />
      <Examples detail={detail} outside={outside} />
      <Cols min={420} gap={24}>
        <CapsAndEnd detail={detail} />
        <Trips detail={detail} />
      </Cols>
      <Cols min={420} gap={24}>
        <Asked detail={detail} />
        <Fingerprint detail={detail} />
      </Cols>
      {detail.given_at === null ? null : <LeftUnder detail={detail} />}
      <Cols min={340}>
        <Never detail={detail} />
        <History detail={detail} />
      </Cols>
      {detail.state === 'proposed' ? <Give detail={detail} act={give} /> : null}
      {give.now.state === 'ok' ? null : <ActAnswer act={give} label={label} />}
    </Stack>
  );
}

function StandingApprovalDetail() {
  const { t, locale } = useWords();
  const go = useGo();
  const [{ standing }] = useParams();
  const read = useRead(
    'standing.get',
    { standing_approval_id: standing },
    { events: ['standing.*', 'approval.*', 'placement.*', 'pause.*', 'notice.*', 'mailbox.*', 'draft.*'] },
  );
  const detail = read.state === 'ready' ? read.data : null;
  const title = useTitle(detail);
  const eyebrow = useEyebrow(detail);
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={detail === null ? undefined : t(subWords[detail.state])}
        lead={
          detail === null ? undefined : (
            <Chip state={chipStates[detail.state]} anchor="state">
              {stateWord(locale, 'standing_approvals', detail.state)}
            </Chip>
          )
        }
        actions={
          <>
            <Button label={t('standingApprovalDetail.approvals')} {...go.way('Approvals')} />
            <Button label={t('standingApprovalDetail.weekly')} icon="compass" {...go.way('WeeklyReview')} />
          </>
        }
      />
      <Row>
        <Link href={go.to('StandingApprovals')}>{t('standingApprovalDetail.back')}</Link>
      </Row>
      {read.state === 'refused' && read.refusal?.reason === 'not_found' ? (
        <Card label={title}>
          <RefusalNote
            refusal={{
              ...read.refusal,
              next: { ...read.refusal.next, text: t('standingApprovalDetail.not_here') },
            }}
          />
        </Card>
      ) : (
        <Reading read={read}>{(data) => <Whole detail={data} outside={read.outside} />}</Reading>
      )}
    </Stack>
  );
}

export default defineScreen('StandingApprovalDetail', {
  Component: StandingApprovalDetail,
  title: (t) => t('screen.StandingApprovalDetail'),
});
