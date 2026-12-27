/** Propose an alternative revision modal (`revision.propose`). */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Field, Input, Modal, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';

type RevisionFull = DataOf<'main', 'revision.get'>;

const { useForm, useGo } = screenHooks('Revision');

export function ProposeRevisionModal({
  open,
  revision,
  onClose,
  onDone,
}: {
  open: boolean;
  revision: RevisionFull;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const [diffWhat, setDiffWhat] = useState('');
  const [diffTo, setDiffTo] = useState('');

  const form = useForm('revision.propose', {
    initial: {
      campaign_id: revision.campaign.id,
      product_id: revision.product_id,
      subject: revision.subject,
      insight_ids: revision.insight_ids,
      reasoning: '',
      diff: { added: [], removed: [], changed: [] },
      expected_effect: '',
      risk: '',
      discards_campaign: false,
    },
    refresh: ['revision.get'],
    onDone: () => {
      setDiffWhat('');
      setDiffTo('');
      onDone(t('revision.propose.done'));
      onClose();
    },
    thenGo: (created) => go.to('Revision', { revision: created.id }),
  });

  const subject = form.field('subject');
  const reasoning = form.field('reasoning');
  const effect = form.field('expected_effect');
  const risk = form.field('risk');

  const updateDiff = (what: string, to: string) => {
    setDiffWhat(what);
    setDiffTo(to);
    const trimmed = what.trim();
    form.set({
      diff: {
        added: [],
        removed: [],
        changed:
          trimmed === ''
            ? []
            : [
                {
                  what: trimmed,
                  from: null,
                  to: to.trim() === '' ? null : to.trim(),
                  part: 'setting',
                  venue_id: null,
                  task_id: null,
                  fact_ids: [],
                  route: null,
                  text_tier: null,
                  due_date: null,
                  minutes: null,
                },
              ],
      },
    });
  };

  return (
    <Modal
      open={open}
      title={t('revision.propose.title')}
      closeLabel={t('revision.answer.reject')}
      onClose={onClose}
      anchor="propose-modal"
      footer={
        <>
          <Button label={t('revision.thread.open')} kind="ghost" onPress={onClose} />
          <ActButton form={form} label={t('revision.propose.submit')} kind="ink" anchor="propose-submit" />
        </>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('revision.propose.about')}
        </Text>
        <Field label={t('revision.propose.subject')} error={subject.error}>
          <Input value={subject.value ?? ''} onChange={subject.onChange} anchor="field-propose-subject" />
        </Field>
        <Field label={t('revision.propose.reasoning')} error={reasoning.error}>
          <Textarea
            value={reasoning.value ?? ''}
            onChange={reasoning.onChange}
            anchor="field-propose-reasoning"
          />
        </Field>
        <Field label={t('revision.propose.effect')} error={effect.error}>
          <Textarea value={effect.value ?? ''} onChange={effect.onChange} anchor="field-propose-effect" />
        </Field>
        <Field label={t('revision.propose.risk')} error={risk.error}>
          <Textarea value={risk.value ?? ''} onChange={risk.onChange} anchor="field-propose-risk" />
        </Field>
        <Field label={t('revision.propose.diff_what')}>
          <Input
            value={diffWhat}
            onChange={(val) => updateDiff(val, diffTo)}
            anchor="field-propose-diff-what"
          />
        </Field>
        <Field label={t('revision.propose.diff_to')}>
          <Input
            value={diffTo}
            onChange={(val) => updateDiff(diffWhat, val)}
            anchor="field-propose-diff-to"
          />
        </Field>
      </Stack>
    </Modal>
  );
}
