/**
 * The stop switches. What a switch stops waits and is not dropped, and none turns itself back on. Each change asks why
 * and says first whom it touches.
 */
import { ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Link, Note, Panel, Row, Rule, Stack, Text } from '@superseo/ui';
import { Fragment, useState } from 'react';
import { isBlank, type SwitchState } from './operations.ts';
import { type Organization, OrganizationField } from './organizations.tsx';
import { ReasonField } from './reason.tsx';

const { useForm, useGo } = screenHooks('AdminOperations');

const refresh = ['kill.list', 'job.list', 'job.stats'] as const;

const kinds = {
  'kill.outbound': {
    name: 'adminOperations.switches.outbound',
    about: 'adminOperations.switches.outbound_about',
    stop: 'adminOperations.switches.outbound_stop',
    go: 'adminOperations.switches.outbound_go',
  },
  'kill.browser': {
    name: 'adminOperations.switches.browser',
    about: 'adminOperations.switches.browser_about',
    stop: 'adminOperations.switches.browser_stop',
    go: 'adminOperations.switches.browser_go',
  },
} as const;
type ForEveryone = keyof typeof kinds;
const isForEveryone = (key: string): key is ForEveryone => Object.hasOwn(kinds, key);

type Told = { readonly key: string; readonly on: boolean };

const wordsOf = (key: string) =>
  isForEveryone(key)
    ? kinds[key]
    : ({
        name: 'adminOperations.switches.agents',
        about: 'adminOperations.switches.agents_about',
        stop: 'adminOperations.switches.agents_stop',
        go: 'adminOperations.switches.agents_go',
      } as const);

function ReasonHint({ on }: { on: boolean }) {
  const { t } = useWords();
  return (
    <Text size="small" tone="dim">
      {t(on ? 'adminOperations.switches.stop_what' : 'adminOperations.switches.go_what')}
    </Text>
  );
}

/** Give it the direction as its key, so that a reason to stop is never the reason to go on. */
function EveryoneForm({
  operation,
  on,
  onDone,
}: {
  operation: ForEveryone;
  on: boolean;
  onDone: () => void;
}) {
  const { t } = useWords();
  const form = useForm(operation, { initial: { on }, record: `${operation} ${on}`, refresh, onDone });
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value);
  return (
    <Col gap={12}>
      <ReasonHint on={on} />
      <ReasonField
        label={t('adminOperations.switches.reason')}
        hint={t('adminOperations.switches.reason_hint')}
        field={reason}
        anchor={`reason-${operation}`}
      />
      <ActButton
        form={form}
        label={t(kinds[operation][on ? 'stop' : 'go'])}
        kind={on ? 'danger' : 'ink'}
        anchor={`set-${operation}`}
        disabled={isEmpty}
        reason={isEmpty ? t('adminOperations.switches.reason_first') : undefined}
      />
    </Col>
  );
}

/** For one organization. Without one, the person chooses it. */
function AgentsForm({
  organization,
  organizations,
  on,
  onDone,
}: {
  organization: string | null;
  organizations: readonly Organization[];
  on: boolean;
  onDone: (org: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('kill.org_agents', {
    initial: organization === null ? { on } : { on, org_id: organization },
    refresh,
    onDone: (_data, { org_id }) => onDone(org_id),
  });
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value) || isBlank(form.values.org_id);
  const place = organization ?? 'new';
  return (
    <Col gap={12}>
      {organization === null ? (
        <OrganizationField organizations={organizations} field={form.field('org_id')} />
      ) : null}
      <ReasonHint on={on} />
      <ReasonField
        label={t('adminOperations.switches.reason')}
        hint={t('adminOperations.switches.reason_hint')}
        field={reason}
        anchor={`reason-agents-${place}`}
      />
      <ActButton
        form={form}
        label={t(on ? 'adminOperations.switches.agents_stop' : 'adminOperations.switches.agents_go')}
        kind={on ? 'danger' : 'ink'}
        anchor={`set-agents-${place}`}
        disabled={isEmpty}
        reason={
          isEmpty
            ? t(
                organization === null
                  ? 'adminOperations.switches.both_first'
                  : 'adminOperations.switches.reason_first',
              )
            : undefined
        }
      />
    </Col>
  );
}

/** What opens the form. It is off, with the reason beside it, for whoever may not set the switch. */
function Opener({
  operation,
  label,
  name,
  anchor,
  isOpen,
  danger,
  onPress,
}: {
  operation: string;
  label: string;
  name?: string | undefined;
  anchor: string;
  isOpen: boolean;
  danger: boolean;
  onPress: () => void;
}) {
  const why = useWhyNot(operation);
  return (
    <Button
      label={label}
      name={name}
      size="small"
      kind={danger ? 'danger' : 'plain'}
      icon={danger ? 'pause' : 'play'}
      expanded={isOpen}
      disabled={why !== null}
      reason={why ?? undefined}
      anchor={anchor}
      onPress={onPress}
    />
  );
}

/** Who set it, when and why. A switch that was never set says so. */
export function SetBy({ state }: { state: Pick<SwitchState, 'set_at' | 'set_by' | 'reason'> }) {
  const { t, format } = useWords();
  const { set_at, set_by, reason } = state;
  if (set_at === null)
    return (
      <Text size="small" tone="faint">
        {t('adminOperations.switches.never')}
      </Text>
    );
  return (
    <Col gap={2}>
      <Text size="small" tone="dim">
        {set_by === null
          ? t('adminOperations.switches.set_at', { at: format.dateTime(set_at) })
          : t('adminOperations.switches.set_by', { at: format.dateTime(set_at), name: set_by })}
      </Text>
      {reason === '' ? null : (
        <Text size="small" tone="dim">
          {t('adminOperations.switches.why', { reason })}
        </Text>
      )}
    </Col>
  );
}

function OneSwitch({ state, onTold }: { state: SwitchState; onTold: (told: Told) => void }) {
  const { t } = useWords();
  const go = useGo();
  const [isOpen, setOpen] = useState(false);
  const { key, org_id, org_name, is_on, hard_off } = state;
  const words = wordsOf(key);
  const place = org_id === null ? key : `${key}-${org_id}`;
  const isStopped = is_on || hard_off;
  const on = !is_on;
  const done = () => {
    setOpen(false);
    onTold({ key: place, on });
  };
  return (
    <Panel look="well" gap={8} anchor={`switch-${place}`} label={t(words.name)}>
      <Row wrap gap={8} justify="spread">
        <Text weight={600}>{org_name ?? t(words.name)}</Text>
        <Chip state={isStopped ? 'foul' : 'fair'}>
          {t(isStopped ? 'adminOperations.switches.stopped' : 'adminOperations.switches.runs')}
        </Chip>
      </Row>
      <Text size="small" tone="dim">
        {t(words.about)}
      </Text>
      <SetBy state={state} />
      {hard_off ? (
        <Note state="foul" title={t('adminOperations.switches.hard')} anchor={`hard-${place}`}>
          <Text>{t('adminOperations.switches.hard_about')}</Text>
        </Note>
      ) : null}
      {org_id === null ? null : (
        <Link href={go.to('AdminCustomers', { org: org_id })} size="small">
          {t('adminOperations.switches.open_org')}
        </Link>
      )}
      <Opener
        operation={key}
        label={t(on ? words.stop : words.go)}
        name={
          org_name === null
            ? undefined
            : t('adminOperations.switches.action_one', {
                action: t(on ? words.stop : words.go),
                name: org_name,
              })
        }
        anchor={`open-${place}`}
        isOpen={isOpen}
        danger={on}
        onPress={() => setOpen(!isOpen)}
      />
      {!isOpen ? null : isForEveryone(key) ? (
        <EveryoneForm key={String(on)} operation={key} on={on} onDone={done} />
      ) : (
        <AgentsForm key={String(on)} organization={org_id} organizations={[]} on={on} onDone={done} />
      )}
    </Panel>
  );
}

/** A switch that this page shows and that only the ops tool on the server sets, such as the read-only one. */
function ShownOnly({ state }: { state: SwitchState }) {
  const { t } = useWords();
  const { key, name, does, is_on, hard_off } = state;
  return (
    <Panel look="well" gap={8} anchor={`switch-${key}`} label={name}>
      <Row wrap gap={8} justify="spread">
        <Text weight={600}>{name}</Text>
        <Chip state={is_on || hard_off ? 'foul' : 'plain'}>
          {t(is_on || hard_off ? 'adminOperations.switches.on' : 'adminOperations.switches.off')}
        </Chip>
      </Row>
      <Text size="small" tone="dim">
        {does}
      </Text>
      <SetBy state={state} />
      <Text size="small" tone="faint">
        {t('adminOperations.switches.ops_only')}
      </Text>
    </Panel>
  );
}

export function Switches({
  switches,
  organizations,
}: {
  switches: readonly SwitchState[];
  organizations: readonly Organization[];
}) {
  const { t } = useWords();
  const go = useGo();
  const [told, setTold] = useState<Told | null>(null);
  const [isNew, setNew] = useState(false);
  const forEveryone = switches.filter(({ key }) => isForEveryone(key));
  const forOne = switches.filter(({ key, org_id }) => key === 'kill.org_agents' && org_id !== null);
  const shownOnly = switches.filter(({ key }) => !isForEveryone(key) && key !== 'kill.org_agents');
  return (
    <Card
      title={t('adminOperations.switches.title')}
      level={2}
      anchor="switches"
      footer={
        <Row wrap gap={12}>
          <Link href={go.to('AdminRecords', { part: 'audit', group: 'kill' })} size="small">
            {t('adminOperations.switches.audit')}
          </Link>
          <Link href={go.to('AdminAbuse')} size="small">
            {t('adminOperations.switches.abuse')}
          </Link>
        </Row>
      }
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminOperations.switches.about')}
        </Text>
        {told === null ? null : (
          <Note
            key={`${told.key} ${told.on}`}
            state={told.on ? 'plain' : 'fair'}
            title={t(told.on ? 'adminOperations.switches.done_stop' : 'adminOperations.switches.done_go')}
            told
            anchor="switched"
          />
        )}
        {forEveryone.map((state) => (
          <OneSwitch key={state.key} state={state} onTold={setTold} />
        ))}
        <Rule />
        <Text weight={600}>{t('adminOperations.switches.agents')}</Text>
        <Text size="small" tone="dim">
          {t(
            forOne.length === 0
              ? 'adminOperations.switches.agents_none'
              : 'adminOperations.switches.agents_some',
          )}
        </Text>
        {forOne.map((state) => (
          <Fragment key={`${state.key} ${state.org_id}`}>
            <OneSwitch state={state} onTold={setTold} />
          </Fragment>
        ))}
        <Opener
          operation="kill.org_agents"
          label={t('adminOperations.switches.agents_new')}
          anchor="open-agents"
          isOpen={isNew}
          danger
          onPress={() => setNew(!isNew)}
        />
        {isNew ? (
          <AgentsForm
            organization={null}
            organizations={organizations.filter(
              ({ id }) => !forOne.some(({ org_id, is_on }) => org_id === id && is_on),
            )}
            on
            onDone={(org) => {
              setNew(false);
              setTold({ key: `kill.org_agents-${org}`, on: true });
            }}
          />
        ) : null}
        {shownOnly.map((state) => (
          <ShownOnly key={state.key} state={state} />
        ))}
      </Stack>
    </Card>
  );
}
