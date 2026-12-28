/**
 * What is asked before an act that needs a value: a reason, a date, stricter terms, or a scope. They stand on the
 * page and not in the card, because a card goes to another tab with its answer.
 */
import { standingKinds } from '@superseo/api-contract/manifest/standing-kinds';
import { standingKindWord, stateWord } from '@superseo/i18n';
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { useProducts } from '@superseo/screens/shell';
import { DateInput, Field, Input, Modal, Segments, Select, Stack, Text, Textarea } from '@superseo/ui';
import { type ReactNode, useState } from 'react';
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
    thenGo: ({ standing_approval }) => go('StandingApprovalDetail', { standing: standing_approval.id }),
  });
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

const csvList = (raw: string): string[] =>
  raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');

function ProposeNew({ product, existing }: { product: string | undefined; existing: readonly Standing[] }) {
  const { t, format, locale } = useWords();
  const { clock, words: engineWords } = useEngine();
  const go = useGo();
  const products = useProducts();
  const between = endsBetween(clock.now().getTime());
  const allProducts = products.state === 'ready' ? products.data.items : [];
  const defaultProductId = allProducts.find((one) => one.key === product)?.id ?? allProducts[0]?.id ?? '';

  const [kind, setKind] = useState<(typeof standingKinds)[number]['key']>('post_api');
  const [productId, setProductId] = useState(defaultProductId);
  const [venueId, setVenueId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [mailboxId, setMailboxId] = useState('');
  const [route, setRoute] = useState<'api' | 'browser' | null>('api');
  const [textKinds, setTextKinds] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [starFrom, setStarFrom] = useState('4');
  const [starTo, setStarTo] = useState('5');
  const [reviewKinds, setReviewKinds] = useState('');
  const [leadKind, setLeadKind] = useState('');
  const [replyDetails, setReplyDetails] = useState('');
  const [scopeLocale, setScopeLocale] = useState('');
  const [fields, setFields] = useState('');
  const [directoryKind, setDirectoryKind] = useState('');
  const [listingText, setListingText] = useState('');

  const spec = standingKinds.find((one) => one.key === kind) ?? standingKinds[0];
  const effectiveProductId = productId !== '' ? productId : defaultProductId;
  const knownVenues = [
    ...new Map(
      existing.flatMap((one) =>
        one.venue_id === null ? [] : [[one.venue_id, one.place?.name ?? one.venue_id]],
      ),
    ).entries(),
  ];
  const knownAccounts = [
    ...new Map(
      existing.flatMap((one) => (one.account_id === null ? [] : [[one.account_id, one.account_id]])),
    ).entries(),
  ];
  const knownMailboxes = [
    ...new Map(
      existing.flatMap((one) => (one.mailbox_id === null ? [] : [[one.mailbox_id, one.mailbox_id]])),
    ).entries(),
  ];

  const scope = (() => {
    const built: Record<string, unknown> = {};
    if (kind === 'post_api' || kind === 'reply_api' || kind === 'browser_post') {
      const list = csvList(textKinds);
      if (list.length > 0) built.text_kinds = list;
      if (campaignId.trim() !== '') built.campaign_id = campaignId.trim();
    } else if (kind === 'review_reply') {
      const from = Number.parseInt(starFrom, 10);
      const to = Number.parseInt(starTo, 10);
      if (Number.isInteger(from) && Number.isInteger(to)) built.star_range = { from, to };
      const list = csvList(reviewKinds);
      if (list.length > 0) built.review_kinds = list;
    } else if (kind === 'email_first') {
      if (leadKind.trim() !== '') built.lead_kind = leadKind.trim();
    } else if (kind === 'email_answer') {
      const list = csvList(replyDetails);
      if (list.length > 0) built.reply_details = list;
    } else if (kind === 'listing_change') {
      if (scopeLocale.trim() !== '') built.locale = scopeLocale.trim();
      const list = csvList(fields);
      if (list.length > 0) built.fields = list;
    } else if (kind === 'directory_form') {
      const list = csvList(directoryKind);
      if (list.length > 0) built.directory_kind = list;
      if (listingText.trim() !== '') built.listing_text = listingText.trim();
    }
    return built;
  })();

  const form = useForm('standing.propose', {
    initial: {
      product_id: effectiveProductId,
      kind,
      venue_id: null,
      account_id: null,
      mailbox_id: null,
      route: (spec.routes[0] ?? null) as 'api' | 'browser' | null,
      scope: {},
      caps: { per_day: 2, per_week: 10 },
      budget_cents: 0,
      ends_at: momentOf(between.usual),
      hold_minutes: 0,
      reason: '',
    },
    refresh,
    thenGo: ({ standing_approval }) => go('StandingApprovalDetail', { standing: standing_approval.id }),
  });

  const reason = form.field('reason');
  const words = useTermWords({
    budget_hint: t('standingApprovals.terms.budget_hint'),
    ends_hint: t('standingApprovals.terms.ends_hint'),
  });
  const submitInput = {
    product_id: effectiveProductId,
    kind,
    venue_id: venueId.trim() === '' ? null : venueId.trim(),
    account_id: spec.from === 'account' && accountId.trim() !== '' ? accountId.trim() : null,
    mailbox_id: spec.from === 'mailbox' && mailboxId.trim() !== '' ? mailboxId.trim() : null,
    route: spec.routes.length > 1 ? route : ((spec.routes[0] ?? null) as 'api' | 'browser' | null),
    scope,
    caps: form.field('caps').value ?? { per_day: 1 },
    budget_cents: form.field('budget_cents').value ?? 0,
    ends_at: form.field('ends_at').value ?? momentOf(between.usual),
    hold_minutes: form.field('hold_minutes').value ?? 0,
    reason: (reason.value ?? '').trim(),
  };
  const canSend =
    effectiveProductId !== '' &&
    submitInput.reason !== '' &&
    (submitInput.caps.per_day != null || submitInput.caps.per_week != null);

  return (
    <Stack gap={12}>
      <Field label={t('standingApprovals.propose.product')}>
        <Select
          value={effectiveProductId === '' ? null : effectiveProductId}
          onChange={(next) => setProductId(next ?? '')}
          empty={t('standingApprovals.propose.product_empty')}
          closeLabel={engineWords('answer.close')}
          anchor="propose-product"
          options={allProducts.map((one) => ({ value: one.id, label: one.name }))}
        />
      </Field>
      <Field label={t('standingApprovals.propose.kind')}>
        <Select
          value={kind}
          onChange={(next) => {
            if (next === null) return;
            const nextKind = next as (typeof standingKinds)[number]['key'];
            setKind(nextKind);
            const nextSpec = standingKinds.find((one) => one.key === nextKind);
            setRoute((nextSpec?.routes[0] ?? null) as 'api' | 'browser' | null);
          }}
          closeLabel={engineWords('answer.close')}
          anchor="propose-kind"
          options={standingKinds.map((one) => ({
            value: one.key,
            label: standingKindWord(locale, one.key),
          }))}
        />
      </Field>
      {spec.routes.length > 1 ? (
        <Field label={t('standingApprovals.propose.route')} group>
          <Segments
            label={t('standingApprovals.propose.route')}
            value={route ?? spec.routes[0] ?? 'api'}
            onChange={(next) => setRoute(next as 'api' | 'browser')}
            options={spec.routes.map((value) => ({ value, label: value }))}
            anchor="propose-route"
          />
        </Field>
      ) : null}
      {spec.names_venue ? (
        <Field label={t('standingApprovals.propose.venue_id')}>
          <Input
            value={venueId}
            onChange={setVenueId}
            placeholder={knownVenues[0]?.[1]}
            mono
            anchor="propose-venue-id"
          />
        </Field>
      ) : null}
      {spec.from === 'account' ? (
        <Field label={t('standingApprovals.propose.account_id')}>
          <Input
            value={accountId}
            onChange={setAccountId}
            placeholder={knownAccounts[0]?.[0]}
            mono
            anchor="propose-account-id"
          />
        </Field>
      ) : null}
      {spec.from === 'mailbox' ? (
        <Field label={t('standingApprovals.propose.mailbox_id')}>
          <Input
            value={mailboxId}
            onChange={setMailboxId}
            placeholder={knownMailboxes[0]?.[0]}
            mono
            anchor="propose-mailbox-id"
          />
        </Field>
      ) : null}
      {kind === 'post_api' || kind === 'reply_api' || kind === 'browser_post' ? (
        <>
          <Field label={t('standingApprovals.propose.scope_text_kinds')}>
            <Input value={textKinds} onChange={setTextKinds} anchor="propose-text-kinds" />
          </Field>
          <Field label={t('standingApprovals.propose.scope_campaign_id')}>
            <Input value={campaignId} onChange={setCampaignId} mono anchor="propose-campaign-id" />
          </Field>
        </>
      ) : null}
      {kind === 'review_reply' ? (
        <>
          <Field label={t('standingApprovals.propose.scope_star_from')}>
            <Input type="number" value={starFrom} onChange={setStarFrom} anchor="propose-star-from" />
          </Field>
          <Field label={t('standingApprovals.propose.scope_star_to')}>
            <Input type="number" value={starTo} onChange={setStarTo} anchor="propose-star-to" />
          </Field>
          <Field label={t('standingApprovals.propose.scope_review_kinds')}>
            <Input value={reviewKinds} onChange={setReviewKinds} anchor="propose-review-kinds" />
          </Field>
        </>
      ) : null}
      {kind === 'email_first' ? (
        <Field label={t('standingApprovals.propose.scope_lead_kind')}>
          <Input value={leadKind} onChange={setLeadKind} anchor="propose-lead-kind" />
        </Field>
      ) : null}
      {kind === 'email_answer' ? (
        <Field label={t('standingApprovals.propose.scope_reply_details')}>
          <Input value={replyDetails} onChange={setReplyDetails} anchor="propose-reply-details" />
        </Field>
      ) : null}
      {kind === 'listing_change' ? (
        <>
          <Field label={t('standingApprovals.propose.scope_locale')}>
            <Input value={scopeLocale} onChange={setScopeLocale} anchor="propose-locale" />
          </Field>
          <Field label={t('standingApprovals.propose.scope_fields')}>
            <Input value={fields} onChange={setFields} anchor="propose-fields" />
          </Field>
        </>
      ) : null}
      {kind === 'directory_form' ? (
        <>
          <Field label={t('standingApprovals.propose.scope_directory_kind')}>
            <Input value={directoryKind} onChange={setDirectoryKind} anchor="propose-directory-kind" />
          </Field>
          <Field label={t('standingApprovals.propose.scope_listing_text')}>
            <Input value={listingText} onChange={setListingText} mono anchor="propose-listing-text" />
          </Field>
        </>
      ) : null}
      <Terms
        words={{
          ...words,
          ends_hint: t('standingApprovals.terms.ends_hint'),
          day_hint: format.number(submitInput.caps.per_day ?? 0),
        }}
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
          anchor="propose-new-reason"
        />
      </Field>
      <ActAnswer act={form.act} label={t('standingApprovals.propose.send')} />
      <ActButton
        act={form.act}
        input={submitInput as Parameters<typeof form.act.act>[0]}
        label={t('standingApprovals.propose.send')}
        kind="ink"
        anchor="propose-new-send"
        disabled={!canSend}
        elsewhere
      />
    </Stack>
  );
}

export function Propose({ product, onClose }: { product: string | undefined; onClose: () => void }) {
  const { t, locale } = useWords();
  const nameOf = useNameOf();
  const [from, setFrom] = useState<string | null>(null);
  const [mode, setMode] = useState<'new' | 'clone'>('new');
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
      {those.length > 0 ? (
        <Segments
          label={t('standingApprovals.propose.title')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'new', label: t('standingApprovals.propose.mode_new') },
            { value: 'clone', label: t('standingApprovals.propose.mode_clone') },
          ]}
          anchor="propose-mode"
        />
      ) : null}
      {mode === 'clone' && those.length > 0 ? (
        <>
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
          {chosen === undefined || chosen.product_id === null ? null : (
            <ProposeFrom key={chosen.id} one={chosen} productId={chosen.product_id} />
          )}
        </>
      ) : (
        <ProposeNew product={product} existing={those} />
      )}
    </Dialog>
  );
}
