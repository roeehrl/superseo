/** LeadDetail: `/leads/[lead]`. Chapter 18a section 11.4. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, MainAside, Note, PageHead, Row, Stack, Way } from '@superseo/ui';
import { DoNotContactCard, OrganizationCard, PeopleCard, StageActionsAndTimeline } from './parts/aside.tsx';
import { FactsAndNotes } from './parts/facts.tsx';
import { closedReasonWords, kindWords, stageWords, wayStages } from './parts/shared.ts';
import { NextStepAndThread } from './parts/thread.tsx';

const { useRead, useParams, useGo } = screenHooks('LeadDetail');

function LeadDetail() {
  const { t, format } = useWords();
  const [{ lead: leadId }] = useParams();
  const go = useGo();

  const read = useRead('lead.get', { lead_id: leadId }, { events: ['lead.*', 'thread.*', 'run.*'] });
  const firstThreadId = read.state === 'ready' ? (read.data.threads[0]?.id ?? null) : null;
  const threadRead = useRead('thread.get', firstThreadId === null ? null : { thread_id: firstThreadId }, {
    events: ['thread.*', 'approval.*'],
  });

  const lead = read.state === 'ready' ? read.data : null;
  const title = lead === null ? t('screen.LeadDetail') : lead.name;
  const eyebrow =
    lead === null
      ? undefined
      : lead.domain === null
        ? t('leadDetail.eyebrow', { kind: t(kindWords[lead.kind]) })
        : t('leadDetail.eyebrow.domain', { kind: t(kindWords[lead.kind]), domain: lead.domain });

  const stageDates = new Map(lead?.stages.map((entry) => [entry.stage, entry.at]) ?? []);
  const currentIndex = lead === null ? -1 : lead.stage === 'closed' ? -1 : wayStages.indexOf(lead.stage);

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={eyebrow}
        title={title}
        sub={lead?.fit.summary ?? undefined}
        actions={
          <Row wrap gap={8}>
            <Button
              label={t('leadDetail.back_all')}
              icon="list"
              href={go.to('Leads', {})}
              anchor="back-to-leads"
            />
            <Button
              label={t('leadDetail.discuss')}
              icon="chat"
              href={go.to('Chats', {})}
              anchor="discuss-lead"
            />
          </Row>
        }
      />

      <Reading read={read}>
        {(data) => (
          <Stack gap={24}>
            {data.do_not_contact ? (
              <Note
                state="foul"
                title={t('leadDetail.dnc.banner_title')}
                actions={
                  <Button
                    label={t('leadDetail.dnc.open_mailboxes')}
                    size="small"
                    href={go.to('Mailboxes', {})}
                  />
                }
              >
                {t('leadDetail.dnc.banner_body')}
              </Note>
            ) : null}
            {data.snoozed_until === null ? null : (
              <Note state="watch">
                {t('leadDetail.snoozed.banner', { day: format.day(data.snoozed_until) })}
              </Note>
            )}
            {data.closed === null ? null : (
              <Note state="plain">
                {t('leadDetail.closed.banner', {
                  reason: t(closedReasonWords[data.closed.reason]),
                })}
              </Note>
            )}
            {data.refresh_run_id === null ? null : (
              <Note
                state="sea"
                actions={
                  <Button
                    label={t('leadDetail.refresh.open_run')}
                    size="small"
                    href={go.to('RunDetail', { run: data.refresh_run_id })}
                  />
                }
              >
                {t('leadDetail.refresh.banner')}
              </Note>
            )}

            <Card level={2} body="tight">
              <Way
                label={t('leadDetail.way.label')}
                words={{
                  done: t('leadDetail.way.done'),
                  now: t('leadDetail.way.now'),
                  ahead: t('leadDetail.way.ahead'),
                  failed: t('leadDetail.way.failed'),
                }}
                steps={wayStages.map((stage, idx) => {
                  const at = stageDates.get(stage);
                  const state =
                    data.stage === 'closed'
                      ? at !== undefined
                        ? 'done'
                        : 'ahead'
                      : idx < currentIndex
                        ? 'done'
                        : idx === currentIndex
                          ? 'now'
                          : 'ahead';
                  return {
                    key: stage,
                    label: t(stageWords[stage]),
                    note: at === undefined ? undefined : format.day(at),
                    state,
                  };
                })}
              />
            </Card>

            <MainAside
              width="wide"
              aside={
                <Stack gap={16}>
                  <OrganizationCard lead={data} />
                  <PeopleCard lead={data} />
                  <DoNotContactCard lead={data} />
                  <StageActionsAndTimeline lead={data} />
                </Stack>
              }
            >
              <NextStepAndThread lead={data} threadId={firstThreadId} threadRead={threadRead} />
              <FactsAndNotes lead={data} outside={read.outside} />
            </MainAside>
          </Stack>
        )}
      </Reading>
    </Stack>
  );
}

export default defineScreen('LeadDetail', {
  Component: LeadDetail,
  title: (t) => t('screen.LeadDetail'),
});
