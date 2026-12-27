/** The scope of this one, proposed as a new one: a wider cap, another end, or a scope that is over. */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Field, Modal, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { useMade } from '../../StandingApprovals/parts/made.ts';
import { endsBetween, momentOf, Terms } from '../../StandingApprovals/parts/terms.tsx';
import { type Detail, isOver, refresh } from './detail.ts';
import { useTermWords } from './words.ts';

const { useForm, useGo } = screenHooks('StandingApprovalDetail');

function Propose({ detail, productId, onClose }: { detail: Detail; productId: string; onClose: () => void }) {
  const { t, format } = useWords();
  const { clock, words: engine } = useEngine();
  const go = useGo();
  useHold('dialog', true);
  const between = endsBetween(clock.now().getTime());
  const { cap_ceiling } = detail;
  const form = useForm('standing.propose', {
    initial: {
      product_id: productId,
      kind: detail.kind,
      venue_id: detail.venue_id,
      account_id: detail.account_id,
      mailbox_id: detail.mailbox_id,
      route: detail.route,
      scope: detail.scope,
      caps: detail.caps,
      budget_cents: detail.budget_cents,
      ends_at: momentOf(between.usual),
      hold_minutes: detail.hold_minutes,
      reason: '',
    },
    refresh,
  });
  useMade(form, (standing) => {
    onClose();
    go('StandingApprovalDetail', { standing });
  });
  const reason = form.field('reason');
  const ceiling = (n: number | undefined) =>
    n === undefined ? undefined : t('standingApprovalDetail.caps.ceiling', { n: format.number(n) });
  const words = useTermWords({
    day_hint: ceiling(cap_ceiling?.per_day),
    week_hint: ceiling(cap_ceiling?.per_week),
    budget_hint: t('standingApprovalDetail.again.budget_hint'),
    ends_hint: t('standingApprovalDetail.again.ends_hint'),
  });
  return (
    <Modal
      open
      strict
      title={t('standingApprovalDetail.again.title')}
      lead={t('standingApprovalDetail.again.about')}
      closeLabel={engine('answer.close')}
      onClose={onClose}
      anchor="propose"
      footer={
        <ActButton
          form={form}
          label={t('standingApprovalDetail.again.send')}
          kind="ink"
          anchor="propose-send"
        />
      }
    >
      <Stack>
        <Text selectable>{detail.sentence}</Text>
        <Terms
          words={words}
          caps={form.field('caps')}
          capErrors={form.errors}
          budget={form.field('budget_cents')}
          ends={form.field('ends_at')}
          hold={form.field('hold_minutes')}
          between={between}
        />
        <Field label={t('standingApprovalDetail.again.reason')} error={reason.error}>
          <Textarea
            value={reason.value ?? ''}
            onChange={reason.onChange}
            rows={3}
            maxLength={1000}
            anchor="propose-reason"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function ProposeAgain({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const [isOpen, setOpen] = useState(false);
  const whyNot = useWhyNot('standing.propose');
  // A product that is gone has nothing to propose for.
  if (detail.product_id === null) return null;
  return (
    <>
      <Button
        label={t(
          isOver(detail) ? 'standingApprovalDetail.again.again' : 'standingApprovalDetail.again.wider',
        )}
        kind="ghost"
        onPress={() => setOpen(true)}
        disabled={whyNot !== null}
        reason={whyNot ?? undefined}
        anchor="propose-again"
      />
      {isOpen ? (
        <Propose detail={detail} productId={detail.product_id} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
