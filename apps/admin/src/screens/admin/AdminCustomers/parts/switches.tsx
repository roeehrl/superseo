/** The feature switches, for everyone or for one organization. Those that another screen sets are shown with their state. */
import { featureSwitches } from '@superseo/api-contract/ops/switches';
import { ActButton, Reading } from '@superseo/screens/answer';
import { useReaches, useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Col, Drawer, Link, List, ListRow, Note, Text } from '@superseo/ui';
import { useState } from 'react';
import { dot, isBlank, orgReadings, type SwitchState } from './customer.ts';
import { ReasonField } from './reason.tsx';

const { useRead, useForm, useGo } = screenHooks('AdminCustomers');

const entryOf = (key: SwitchState['key']) => featureSwitches.find((one) => one.key === key);
const isSetHere = (key: SwitchState['key']) => entryOf(key)?.set_with === 'switch.set';
const needsOwner = (key: SwitchState['key']) => entryOf(key)?.role === 'owner';

function Form({ state, onDone }: { state: SwitchState; onDone: (on: boolean) => void }) {
  const { t } = useWords();
  const on = !state.is_on;
  const form = useForm('switch.set', {
    initial: { key: state.key, is_on: on, ...(state.org_id === null ? {} : { org_id: state.org_id }) },
    record: `${state.key} ${on}`,
    refresh: ['switch.list', ...orgReadings],
    onDone: ({ is_on }) => onDone(is_on),
  });
  const reason = form.field('reason');
  const isEmpty = isBlank(reason.value);
  const stops = state.on_means === 'stopped' && on;
  return (
    <Col gap={12}>
      <Text>{state.does}</Text>
      <Text size="small" tone="dim">
        {state.org_name === null
          ? t('adminCustomers.switch.everyone_about')
          : t('adminCustomers.switch.one_about', { name: state.org_name })}
      </Text>
      <ReasonField
        label={t('adminCustomers.reason.label')}
        hint={t('adminCustomers.reason.hint')}
        field={reason}
        anchor="switch-reason"
      />
      <ActButton
        form={form}
        label={t(on ? 'adminCustomers.switch.turn_on' : 'adminCustomers.switch.turn_off')}
        kind={stops ? 'danger' : 'ink'}
        anchor="switch-act"
        disabled={isEmpty}
        reason={isEmpty ? t('adminCustomers.reason.first') : undefined}
      />
    </Col>
  );
}

function OneSwitch({ state, last, onOpen }: { state: SwitchState; last: boolean; onOpen: () => void }) {
  const { t, format } = useWords();
  const go = useGo();
  const why = useWhyNot('switch.set');
  const isOwner = useReaches('owner');
  const { key, name, does, org_id, is_on, on_means, hard_off, set_at, set_by, reason } = state;
  const isStop = on_means === 'stopped';
  const refused = why ?? (needsOwner(key) && !isOwner ? t('adminCustomers.switch.needs_owner') : undefined);
  return (
    <ListRow
      title={name}
      last={last}
      anchor={org_id === null ? `switch-everyone-${key}` : `switch-${key}`}
      lead={
        <Chip state={is_on ? (isStop ? 'foul' : 'fair') : 'plain'}>
          {t(is_on ? 'adminCustomers.switch.on' : 'adminCustomers.switch.off')}
        </Chip>
      }
      trail={
        isSetHere(key) ? (
          <Button
            label={t('adminCustomers.change.change')}
            name={t('adminCustomers.change.change_one', { name })}
            size="small"
            disabled={refused !== undefined}
            reason={refused}
            anchor={org_id === null ? `set-everyone-${key}` : `set-${key}`}
            onPress={onOpen}
          />
        ) : undefined
      }
      meta={
        <Text size="small" tone="dim">
          {does}
        </Text>
      }
    >
      <Col gap={4}>
        <Text size="small" tone="dim">
          {set_at === null
            ? t('adminCustomers.switch.never')
            : [
                set_by === null
                  ? t('adminCustomers.switch.set_at', { at: format.dateTime(set_at) })
                  : t('adminCustomers.switch.set_by', { at: format.dateTime(set_at), name: set_by }),
                ...(reason === '' ? [] : [reason]),
              ].join(dot)}
        </Text>
        {hard_off ? (
          <Text size="small" tone="foul">
            {t('adminCustomers.switch.hard')}
          </Text>
        ) : null}
        {isSetHere(key) ? null : key.startsWith('abuse.') && org_id !== null ? (
          <Link href={go.to('AdminAbuse', { org: org_id })} size="small">
            {t('adminCustomers.switch.in_abuse')}
          </Link>
        ) : (
          <Text size="small" tone="faint">
            {t('adminCustomers.switch.in_operations')}
          </Text>
        )}
      </Col>
    </ListRow>
  );
}

/** Of one organization, or without one those that hold for everyone. */
export function Switches({ org }: { org: { readonly id: string; readonly name: string } | null }) {
  const { t } = useWords();
  const { words } = useEngine();
  // A switch that stops work writes an event. One that lets something happen has none, and its act reads this again.
  const read = useRead('switch.list', org === null ? {} : { org_id: org.id }, { events: ['pause.*'] });
  const [open, setOpen] = useState<SwitchState['key'] | null>(null);
  const [told, setTold] = useState<boolean | null>(null);
  const title =
    org === null ? t('adminCustomers.switch.everyone') : t('adminCustomers.switch.title', { name: org.name });
  return (
    <Card
      title={title}
      level={2}
      body="flush"
      note={t(org === null ? 'adminCustomers.switch.everyone_note' : 'adminCustomers.switch.note')}
      anchor={org === null ? 'switches-everyone' : 'switches'}
    >
      <Reading read={read}>
        {({ switches }) => {
          // The switch of one mailbox stands beside that mailbox, in Abuse.
          const shown = switches.filter(
            ({ org_id, mailbox_id }) => mailbox_id === null && org_id === (org?.id ?? null),
          );
          const opened = shown.find(({ key }) => key === open);
          return (
            <>
              {told === null ? null : (
                <Card ground="none">
                  <Note
                    state="fair"
                    title={t(told ? 'adminCustomers.switch.is_on' : 'adminCustomers.switch.is_off')}
                    told
                    anchor={org === null ? 'switched-everyone' : 'switched'}
                  />
                </Card>
              )}
              <List label={title}>
                {shown.map((state, place) => (
                  <OneSwitch
                    key={state.key}
                    state={state}
                    last={place === shown.length - 1}
                    onOpen={() => {
                      setTold(null);
                      setOpen(state.key);
                    }}
                  />
                ))}
              </List>
              {opened === undefined ? null : (
                <Drawer
                  open
                  title={opened.name}
                  closeLabel={words('answer.close')}
                  onClose={() => setOpen(null)}
                  anchor="one-switch"
                >
                  <Form
                    key={opened.key}
                    state={opened}
                    onDone={(on) => {
                      setOpen(null);
                      setTold(on);
                    }}
                  />
                </Drawer>
              )}
            </>
          );
        }}
      </Reading>
    </Card>
  );
}
