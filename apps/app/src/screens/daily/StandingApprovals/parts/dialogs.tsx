/**
 * What is asked before an act that needs a value: a reason, a date, stricter terms, or a scope. They stand on the
 * page and not in the card, because a card goes to another tab with its answer.
 */
import { stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { DateInput, Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
import { useMade } from './made.ts';
import { isLeftOut, notAllowed, refresh, type Standing, useNameOf } from './standing.ts';
import { dayOf, endsBetween, momentOf, Terms, type TermWords } from './terms.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('StandingApprovals');

export type Asked = 'tighten' | 'decline' | 'renew' | 'end';
interface DialogProps {
  readonly one: Standing;
  readonly onClose: () => void;
  readonly onTold: (said: string) => void;
}

const cents = 10_000;
const minute = 60_000;

function useTermWords(more: Partial<TermWords>): TermWords {
  const { t, format } = useWords();
  return {
    per_day: t('standingApprovals.terms.per_day'),
    per_week: t('standingApprovals.terms.per_week'),
    budget: t('standingApprovals.terms.budget'),
    budget_unit: t('standingApprovals.terms.dollars'),
    ends: t('standingApprovals.terms.ends'),
    hold: t('standingApprovals.terms.hold'),
    hold_none: t('standingApprovals.terms.hold_none'),
    holdOf: (minutes) => format.duration(minutes * minute),
    ...more,
  };
}

function Dialog({
  title,
  lead,
  anchor,
  footer,
  onClose,
  children,
}: {
  title: string;
  lead: string;
  anchor: string;
  footer: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { words } = useEngine();
  useHold('dialog', true);
  return (
    <Modal
      open
      strict
      title={title}
      lead={lead}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor={anchor}
      footer={footer}
    >
      <Stack>{children}</Stack>
    </Modal>
  );
}

function Tighten({ one, onClose, onTold }: DialogProps) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nameOf = useNameOf();
  const { caps, budget_cents, ends_at, hold_minutes } = one;
  const source = { caps, budget_cents, ends_at, hold_minutes };
  const form = useForm('standing.tighten', {
    initial: { standing_approval_id: one.id, ...source },
    source,
    refresh,
    onDone: () => {
      onTold(t('standingApprovals.told.tightened', { name: nameOf(one) }));
      onClose();
    },
  });
  const hint = (cap: number | null) =>
    cap === null
      ? t('standingApprovals.terms.no_cap')
      : t('standingApprovals.terms.now', { n: format.number(cap) });
  const words = useTermWords({
    day_hint: hint(caps.per_day),
    week_hint: hint(caps.per_week),
    budget_hint: t('standingApprovals.terms.budget_now', { amount: format.money(budget_cents * cents) }),
    ends_hint: t('standingApprovals.terms.ends_now', { day: format.day(ends_at) }),
  });
  return (
    <Dialog
      title={t('standingApprovals.tighten.title')}
      lead={t('standingApprovals.tighten.lead')}
      anchor="tighten-dialog"
      onClose={onClose}
      footer={
        <ActButton
          form={form}
          label={t('standingApprovals.act.tighten')}
          kind="ink"
          anchor="tighten-send"
          disabled={!form.isDirty}
          reason={form.isDirty ? undefined : t('standingApprovals.tighten.unchanged')}
        />
      }
    >
      <Text weight={600}>{nameOf(one)}</Text>
      <ChangedNote
        changed={form.changed}
        labels={{
          caps: t('standingApprovals.card.caps'),
          budget_cents: words.budget,
          ends_at: words.ends,
          hold_minutes: words.hold,
        }}
      />
      <Terms
        words={words}
        caps={form.field('caps')}
        capErrors={form.errors}
        budget={form.field('budget_cents')}
        ends={form.field('ends_at')}
        hold={form.field('hold_minutes')}
        between={{ min: endsBetween(clock.now().getTime()).min, max: dayOf(ends_at) }}
        leastHold={hold_minutes}
      />
    </Dialog>
  );
}

function Decline({ one, onClose, onTold }: DialogProps) {
  const { t } = useWords();
  const nameOf = useNameOf();
  const form = useForm('standing.decline', {
    initial: { standing_approval_id: one.id, reason: '' },
    refresh,
    onDone: () => {
      onTold(t('standingApprovals.told.declined', { name: nameOf(one) }));
      onClose();
    },
  });
  const reason = form.field('reason');
  return (
    <Dialog
      title={t('standingApprovals.decline.title')}
      lead={t('standingApprovals.decline.lead')}
      anchor="decline-dialog"
      onClose={onClose}
      footer={
        <ActButton
          form={form}
          label={t('standingApprovals.act.decline')}
          kind="ink"
          anchor="decline-send"
          disabled={isLeftOut(one) || (reason.value ?? '').trim() === ''}
          reason={notAllowed(one)}
        />
      }
    >
      <Text weight={600}>{nameOf(one)}</Text>
      <Field label={t('standingApprovals.decline.reason')} error={reason.error}>
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={3}
          maxLength={1000}
          anchor="decline-reason"
        />
      </Field>
    </Dialog>
  );
}

function Renew({ one, onClose, onTold }: DialogProps) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const nameOf = useNameOf();
  const between = endsBetween(clock.now().getTime());
  const form = useForm('standing.renew', {
    initial: { standing_approval_id: one.id, ends_at: momentOf(between.usual) },
    refresh,
    onDone: ({ ends_at }) => {
      onTold(t('standingApprovals.told.renewed', { name: nameOf(one), day: format.day(ends_at) }));
      onClose();
    },
  });
  const ends = form.field('ends_at');
  return (
    <Dialog
      title={t('standingApprovals.renew.title')}
      lead={t('standingApprovals.renew.lead')}
      anchor="renew-dialog"
      onClose={onClose}
      footer={
        <ActButton
          form={form}
          label={
            ends.value === undefined
              ? t('standingApprovals.act.renew')
              : t('standingApprovals.renew.send', { day: format.day(ends.value) })
          }
          kind="ink"
          anchor="renew-send"
          disabled={ends.value === undefined || isLeftOut(one)}
          reason={notAllowed(one)}
        />
      }
    >
      <Text>{one.sentence}</Text>
      <Field label={t('standingApprovals.renew.until')} error={ends.error}>
        <DateInput
          value={ends.value === undefined ? '' : dayOf(ends.value)}
          onChange={(day) => ends.onChange(day === '' ? undefined : momentOf(day))}
          min={between.min}
          max={between.max}
          anchor="renew-until"
        />
      </Field>
    </Dialog>
  );
}

function End({ one, onClose, onTold }: DialogProps) {
  const { t } = useWords();
  const nameOf = useNameOf();
  const [reason, setReason] = useState('');
  const act = useAct('standing.end', {
    refresh,
    onDone: () => {
      onTold(t('standingApprovals.told.ended', { name: nameOf(one) }));
      onClose();
    },
  });
  const said = reason.trim();
  return (
    <Dialog
      title={t('standingApprovals.end.title')}
      lead={t('standingApprovals.end.lead')}
      anchor="end-dialog"
      onClose={onClose}
      footer={
        <ActButton
          act={act}
          input={{ standing_approval_id: one.id, ...(said === '' ? {} : { reason: said }) }}
          label={t('standingApprovals.act.end')}
          kind="danger"
          anchor="end-send"
          elsewhere
        />
      }
    >
      <Text weight={600}>{nameOf(one)}</Text>
      <Field label={t('standingApprovals.end.reason')}>
        <Input value={reason} onChange={setReason} maxLength={1000} anchor="end-reason" />
      </Field>
      <ActAnswer act={act} label={t('standingApprovals.act.end')} />
    </Dialog>
  );
}

const dialogs = { tighten: Tighten, decline: Decline, renew: Renew, end: End } as const satisfies Record<
  Asked,
  (props: DialogProps) => ReactNode
>;

export function AskFor({ what, ...props }: DialogProps & { readonly what: Asked }) {
  const One = dialogs[what];
  return <One key={props.one.id} {...props} />;
}

/** The scope of one that is there, with terms of its own. */
function ProposeFrom({ one, productId }: { one: Standing; productId: string }) {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const whole = useRead('standing.get', { standing_approval_id: one.id }, { events: ['standing.*'] });
  const ceiling = whole.state === 'ready' ? whole.data.cap_ceiling : null;
  const between = endsBetween(clock.now().getTime());
  const form = useForm('standing.propose', {
    initial: {
      product_id: productId,
      kind: one.kind,
      venue_id: one.venue_id,
      account_id: one.account_id,
      mailbox_id: one.mailbox_id,
      route: one.route,
      scope: one.scope,
      caps: one.caps,
      budget_cents: one.budget_cents,
      ends_at: momentOf(between.usual),
      hold_minutes: one.hold_minutes,
      reason: '',
    },
    refresh,
  });
  useMade(form, (standing) => go('StandingApprovalDetail', { standing }));
  const reason = form.field('reason');
  const most = (n: number | undefined) =>
    n === undefined ? undefined : t('standingApprovals.terms.ceiling', { n: format.number(n) });
  const words = useTermWords({
    day_hint: most(ceiling?.per_day),
    week_hint: most(ceiling?.per_week),
    budget_hint: t('standingApprovals.terms.budget_hint'),
    ends_hint: t('standingApprovals.terms.ends_hint'),
  });
  return (
    <Stack>
      <Text>{one.sentence}</Text>
      <Terms
        words={words}
        caps={form.field('caps')}
        capErrors={form.errors}
        budget={form.field('budget_cents')}
        ends={form.field('ends_at')}
        hold={form.field('hold_minutes')}
        between={between}
      />
      <Field label={t('standingApprovals.propose.reason')} error={reason.error}>
        <Textarea
          value={reason.value ?? ''}
          onChange={reason.onChange}
          rows={3}
          maxLength={1000}
          anchor="propose-reason"
        />
      </Field>
      <ActButton form={form} label={t('standingApprovals.propose.send')} kind="ink" anchor="propose-send" />
    </Stack>
  );
}

export function Propose({ product, onClose }: { product: string | undefined; onClose: () => void }) {
  const { t, locale } = useWords();
  const nameOf = useNameOf();
  const [from, setFrom] = useState<string | null>(null);
  const { words } = useEngine();
  const list = useRead(
    'standing.list',
    { limit: 200, ...(product === undefined ? {} : { product_id: product }) },
    { events: ['standing.*'] },
  );
  // One whose product is gone has nothing to propose for.
  const those = list.state === 'ready' ? list.data.items.filter((one) => one.product_id !== null) : [];
  const chosen = those.find((one) => one.id === from);
  return (
    <Dialog
      title={t('standingApprovals.propose.title')}
      lead={t('standingApprovals.propose.lead')}
      anchor="propose-dialog"
      onClose={onClose}
      footer={null}
    >
      {list.state === 'ready' && those.length === 0 ? (
        <Text>{t('standingApprovals.propose.none')}</Text>
      ) : (
        <Field label={t('standingApprovals.propose.from')}>
          <Select
            value={from}
            onChange={setFrom}
            empty={t('standingApprovals.propose.choose')}
            closeLabel={words('answer.close')}
            anchor="propose-from"
            options={those.map((one) => ({
              value: one.id,
              label: t('standingApprovals.propose.state', {
                name: nameOf(one),
                state: stateWord(locale, 'standing_approvals', one.state),
              }),
            }))}
          />
        </Field>
      )}
      {chosen === undefined || chosen.product_id === null ? null : (
        <ProposeFrom key={chosen.id} one={chosen} productId={chosen.product_id} />
      )}
    </Dialog>
  );
}
