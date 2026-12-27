/** A small app over lines of the real screen list, with screens that use every part of the engine. */
import { mainContractLoaders } from '@superseo/api-contract/ops/main';
import { mainOperations } from '@superseo/api-contract/registry';
import { type MainScreenName, mainScreen } from '@superseo/api-contract/screens';
import { mainWords } from '@superseo/i18n/main';
import { fixedId } from '@superseo/testing/ids';
import { Button, Empty, Field, Heading, Input, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import {
  ActAnswer,
  ActButton,
  isHidden,
  LevelPlaceholder,
  ListReading,
  Reading,
} from '../src/answer/index.ts';
import type { AppDefinition, ScreenInfo } from '../src/define/app.ts';
import { freshRules } from '../src/define/fresh.ts';
import { defineScreen, screenHooks, shellHooks } from '../src/define/index.ts';
import { pagesBefore } from '../src/define/outside-pages.ts';
import { ChangedNote } from '../src/form/index.ts';
import { ok, screenTests } from '../src/testing/index.ts';

const info = (name: MainScreenName, more: Partial<ScreenInfo> = {}): ScreenInfo => {
  const { address, other_addresses, params, role, shell } = mainScreen(name);
  return {
    name,
    group: 'daily',
    shell,
    frame: shell === 'phone' ? 'phone' : 'main',
    addresses: [address, ...other_addresses],
    params,
    role,
    acts_as: null,
    power_mode: false,
    agent_may_show: true,
    registers_view: true,
    agent_bar: null,
    marks: [],
    parent: null,
    tab: null,
    step: null,
    mirrors: null,
    ...more,
  };
};

const facts = screenHooks('ProductProfile');

function Facts() {
  const [params, setParams] = facts.useParams();
  const go = facts.useGo();
  const [isHeld, setHeld] = useState(false);
  const read = facts.useReadPages(
    'fact.list',
    { product_id: product, ...(params.facts === 'proposed' ? { states: ['proposed'] as const } : {}) },
    { events: ['product.*'], hold: isHeld },
  );
  const names = facts.useRead('fact.names_get', params.version === null ? null : { product_id: product }, {
    events: [],
    records: [{ kind: 'products', id: product }],
  });
  const confirm = facts.useAct('fact.confirm', { refresh: ['fact.list'] });
  const remove = facts.useAct('fact.never_say_remove');
  return (
    <Stack>
      <Heading level={1}>Profile and facts</Heading>
      <Text>{`Showing ${params.facts ?? 'all'}`}</Text>
      <Row wrap>
        <Text>{isHeld ? 'held' : 'loose'}</Text>
        <ActButton
          act={remove}
          input={{ entry_id: product, reason: 'It is said now' }}
          label="Remove the entry"
        />
      </Row>
      <ActAnswer
        act={confirm}
        label="Confirm the fact"
        done="Confirmed"
        undo={() => fixedId('decision', 'one')}
      />
      <ListReading read={read} empty={<Empty>No fact was found</Empty>}>
        {(items) =>
          items.map((fact) => (
            <Row key={fact.id} anchor={`fact-${fact.id}`} label={fact.statement}>
              <Text>{fact.statement}</Text>
              <ActButton
                act={confirm}
                elsewhere
                input={{ fact_id: fact.id }}
                label={`Confirm ${fact.statement}`}
                anchor={`confirm-${fact.id}`}
              />
            </Row>
          ))
        }
      </ListReading>
      <Reading read={names}>{(data) => <Text>{`${data.own_names.length} names`}</Text>}</Reading>
      <Controls
        onHold={() => setHeld(true)}
        onProposed={() => setParams({ facts: 'proposed' })}
        onToday={() => go('Main')}
      />
    </Stack>
  );
}

function Controls(props: { onHold: () => void; onProposed: () => void; onToday: () => void }) {
  return (
    <Row wrap>
      <Button label="Hold" onPress={props.onHold} />
      <Button label="Only proposed" onPress={props.onProposed} />
      <Button label="Today" onPress={props.onToday} />
    </Row>
  );
}

const settings = screenHooks('Onboard3Profile');

function Propose() {
  const read = settings.useRead('fact.never_say_list', { product_id: product }, { events: ['product.*'] });
  const saved = read.state === 'ready' ? read.data.items[0]?.value : undefined;
  const form = settings.useForm('fact.never_say_add', {
    initial: { kind: 'phrase', value: '', reason: '' },
    ...(saved === undefined ? {} : { source: { value: saved } }),
    sourceBy: 'Dana',
    refresh: ['fact.never_say_list'],
  });
  const value = form.field('value');
  return (
    <Stack>
      <Heading level={1}>Never say</Heading>
      <ChangedNote changed={form.changed} labels={{ value: 'Phrase' }} />
      <Field label="Phrase" error={value.error}>
        <Input value={value.value ?? ''} onChange={value.onChange} />
      </Field>
      <Text>{form.isDirty ? 'has edits' : 'as saved'}</Text>
      <ActButton form={form} label="Add the phrase" />
    </Stack>
  );
}

const shell = shellHooks('main');
function Today() {
  const read = shell.useRead('notification.list', {}, { events: [] });
  return (
    <Stack>
      <Heading level={1}>Today</Heading>
      <Reading read={read}>
        {(data) =>
          isHidden(data) ? <LevelPlaceholder hidden={data} /> : <Text>{`${data.items.length} notices`}</Text>
        }
      </Reading>
    </Stack>
  );
}

export const product = fixedId('product', 'pad');

export const app: AppDefinition = {
  server: 'main',
  home: '/today',
  screens: [
    info('ProductProfile', { marks: ['fact-<id>'] }),
    info('Onboard3Profile'),
    info('AccessLog'),
    info('ApprovalDetail'),
    info('StandingApprovalDetail'),
    info('Main'),
    info('Knowledge'),
    info('PhoneToday'),
    info('Operations'),
    info('AgentLogins', { role: 'admin' }),
    ...pagesBefore('main'),
  ],
  registry: {
    ProductProfile: async () => ({
      default: defineScreen('ProductProfile', { Component: Facts, title: () => 'Profile and facts' }),
    }),
    Onboard3Profile: async () => ({
      default: defineScreen('Onboard3Profile', { Component: Propose, title: () => 'Never say' }),
    }),
    PhoneToday: async () => ({
      default: defineScreen('PhoneToday', { Component: Today, title: () => 'Today' }),
    }),
    Knowledge: async () => ({
      default: defineScreen('Knowledge', {
        Component: () => {
          throw new Error('The code of this screen has a fault');
        },
        title: () => 'Knowledge',
      }),
    }),
    AccessLog: async () => ({
      default: defineScreen('AccessLog', {
        Component: () => <Heading level={1}>Access log</Heading>,
        title: () => 'Access log',
      }),
    }),
    AgentLogins: async () => ({
      default: defineScreen('AgentLogins', {
        Component: () => <Heading level={1}>Every login</Heading>,
        Below: ({ params }) => (
          <>
            <Heading level={1}>Agent logins</Heading>
            <Text>{`Your own, with ${params.login}`}</Text>
          </>
        ),
        title: () => 'Agent logins',
      }),
    }),
    SignIn: async () => ({
      default: defineScreen('SignIn', {
        Component: () => <Heading level={1}>Sign in</Heading>,
        title: () => 'Sign in',
      }),
    }),
  },
  words: mainWords,
  operations: Object.fromEntries(
    mainOperations.map(({ name, effect, release, role }) => [name, [effect, release, role]] as const),
  ),
  fresh: freshRules.main,
  contracts: mainContractLoaders,
  Frame: null,
};

export const { renderScreen, conformsToList } = screenTests(app, 'main');

const act = { by: null, at: '2027-01-11T09:00:00.000Z' };
export const factOf = (name: string, state: 'proposed' | 'confirmed' = 'proposed') => ({
  id: fixedId('fact', name),
  product_id: product,
  statement: name,
  state,
  is_public: true,
  valid_until: null,
  source: { source_id: null, url: null, place: null, from_outside: false, changed_at: null },
  replaces_fact_id: null,
  proposed: act,
  confirmed: state === 'confirmed' ? act : null,
  rejected: null,
  retired: null,
});
export const factsPage = (names: readonly string[], next_cursor: string | null = null) =>
  ok({
    items: names.map((name) => ({ ...factOf(name), standing_approvals: [] })),
    next_cursor,
    stopped_28_days: 0,
  });
