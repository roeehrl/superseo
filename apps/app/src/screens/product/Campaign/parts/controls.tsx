/** Campaign state actions: confirm, pause, resume, finish, and discard (DANGER). Chapter 18a section 9.4. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Row, Stack } from '@superseo/ui';
import { type CampaignFull, refresh } from './campaign.ts';

const { useAct } = screenHooks('Campaign');

export function CampaignControls({
  campaign,
  onEdit,
  onDone,
}: {
  campaign: CampaignFull;
  onEdit: () => void;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const confirm = useAct('campaign.confirm', {
    refresh,
    onDone: () => onDone(t('campaign.act.confirmed')),
  });
  const pause = useAct('campaign.pause', {
    refresh,
    onDone: ({ held }) =>
      onDone(
        [
          t('campaign.act.paused', { count: held.tasks }),
          ...(held.sequences === 0 ? [] : [t('campaign.act.paused_seq', { count: held.sequences })]),
        ].join(' '),
      ),
  });
  const resume = useAct('campaign.resume', {
    refresh,
    onDone: ({ released }) =>
      onDone(
        [
          t('campaign.act.resumed', { count: released.tasks }),
          ...(released.sequences === 0 ? [] : [t('campaign.act.resumed_seq', { count: released.sequences })]),
          ...released.still_paused.map(({ name, why }) => t('campaign.act.still_paused', { name, why })),
        ].join(' '),
      ),
  });
  const finish = useAct('campaign.finish', {
    refresh,
    onDone: () => onDone(t('campaign.act.finished')),
  });
  const discard = useAct('campaign.discard', {
    refresh,
    onDone: () => onDone(t('campaign.act.discarded')),
  });
  const { whyNot: saveWhyNot } = useAct('campaign.save');

  const { id, state } = campaign;
  const input = { campaign_id: id };

  return (
    <Stack gap={8}>
      <Row wrap gap={8}>
        {state === 'proposed' ? (
          <ActButton
            act={confirm}
            input={input}
            label={t('campaign.act.confirm')}
            kind="primary"
            icon="check"
            size="small"
            anchor="confirm-campaign"
            elsewhere
          />
        ) : null}
        {state === 'active' ? (
          <ActButton
            act={pause}
            input={input}
            label={t('campaign.act.pause')}
            icon="pause"
            size="small"
            anchor="pause-campaign"
            elsewhere
          />
        ) : null}
        {state === 'paused' ? (
          <ActButton
            act={resume}
            input={input}
            label={t('campaign.act.resume')}
            icon="play"
            kind="primary"
            size="small"
            anchor="resume-campaign"
            elsewhere
          />
        ) : null}
        {state === 'active' || state === 'paused' ? (
          <ActButton
            act={finish}
            input={input}
            label={t('campaign.act.finish')}
            icon="check"
            size="small"
            anchor="finish-campaign"
            elsewhere
          />
        ) : null}
        {state === 'proposed' || state === 'active' || state === 'paused' ? (
          <>
            <Button
              label={t('campaign.edit')}
              name={t('campaign.edit_campaign')}
              icon="edit"
              size="small"
              anchor="edit-campaign"
              disabled={saveWhyNot !== null}
              reason={saveWhyNot ?? undefined}
              call={{ operation: 'campaign.save', input }}
              onPress={onEdit}
            />
            <ActButton
              act={discard}
              input={input}
              label={t('campaign.act.discard')}
              kind="danger"
              size="small"
              anchor="discard-campaign"
              elsewhere
            />
          </>
        ) : null}
      </Row>
      <ActAnswer act={confirm} label={t('campaign.act.confirm')} />
      <ActAnswer
        act={pause}
        label={t('campaign.act.pause')}
        done={
          pause.now.state === 'ok'
            ? t('campaign.act.paused', { count: pause.now.data.held.tasks })
            : undefined
        }
      />
      <ActAnswer
        act={resume}
        label={t('campaign.act.resume')}
        done={
          resume.now.state === 'ok'
            ? t('campaign.act.resumed', { count: resume.now.data.released.tasks })
            : undefined
        }
      />
      <ActAnswer act={finish} label={t('campaign.act.finish')} />
      <ActAnswer
        act={discard}
        label={t('campaign.act.discard')}
        done={
          discard.now.state === 'ok'
            ? `${t('campaign.act.discarded')} (${format.number(discard.now.data.results.placements)})`
            : undefined
        }
      />
    </Stack>
  );
}
