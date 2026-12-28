import { useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  type ButtonKind,
  Checkbox,
  Cols,
  Crumbs,
  DateInput,
  Field,
  IconButton,
  Input,
  NavItem,
  productColor,
  Radios,
  Row,
  Segments,
  Select,
  Stack,
  Switch,
  Tabs,
  Textarea,
} from '../../src/index.ts';
import type { GalleryPart } from '../part.tsx';

const kinds: readonly { kind: ButtonKind; label: string }[] = [
  { kind: 'primary', label: 'Approve and send' },
  { kind: 'ink', label: 'Save the plan' },
  { kind: 'sea', label: 'Ask the agent' },
  { kind: 'plain', label: 'Read the draft' },
  { kind: 'ghost', label: 'Leave it' },
  { kind: 'danger', label: 'End the login' },
];
const nothing = () => {};

const Buttons = () => (
  <Stack gap={12}>
    <Row gap={8} wrap>
      {kinds.map((one) => (
        <Button key={one.kind} {...one} onPress={nothing} />
      ))}
    </Row>
    <Row gap={8} wrap>
      {kinds.map((one) => (
        <Button key={one.kind} {...one} onPress={nothing} disabled />
      ))}
    </Row>
    <Row gap={8} wrap>
      <Button label="Small" size="small" onPress={nothing} />
      <Button label="Medium" onPress={nothing} />
      <Button label="Large" size="large" kind="primary" onPress={nothing} />
      <Button label="With an icon" icon="check" onPress={nothing} />
      <Button label="Next" iconEnd="arrow" onPress={nothing} />
      <Button label="A link" href="/queue" />
      <Button label="Open menu" iconEnd="down" expanded={false} onPress={nothing} />
      <Button label="Kept" pressed onPress={nothing} />
      <Button label="Sending" busy onPress={nothing} />
    </Row>
    <Button label="Pause all agents" kind="danger" disabled reason="Needs an admin" />
    <Row gap={8}>
      <IconButton icon="copy" label="Copy" onPress={nothing} />
      <IconButton icon="x" kind="ghost" label="Close" onPress={nothing} />
      <IconButton icon="more" size="small" label="More" onPress={nothing} />
      <IconButton icon="pause" label="Pause" onPress={nothing} disabled />
    </Row>
    <Button label="As wide as its place" kind="primary" block onPress={nothing} />
  </Stack>
);

function Fields() {
  const [text, setText] = useState('Codonic');
  const [long, setLong] = useState('We found this in our own code first.\nThen we wrote the check.');
  const [place, setPlace] = useState<'hn' | 'reddit' | null>('hn');
  const [none, setNone] = useState<'hn' | null>(null);
  const [day, setDay] = useState('2027-01-14');
  const [time, setTime] = useState('09:30');
  return (
    <Cols min={280} gap={16}>
      <Field label="Name" hint="As people see it.">
        <Input value={text} onChange={setText} />
      </Field>
      <Field label="Address" note="optional">
        <Input value="" onChange={nothing} type="url" placeholder="https://" icon="link" />
      </Field>
      <Field label="Budget" error="The most your plan allows is 40.">
        <Input value="60" onChange={nothing} type="number" unit="dollars a day" />
      </Field>
      <Field label="Key" hint="You see it once.">
        <Input value="hidden" onChange={nothing} secret mono />
      </Field>
      <Field label="Plan" disabled>
        <Input value="Team" onChange={nothing} />
      </Field>
      <Field label="Place">
        <Select
          options={[
            { value: 'hn', label: 'Hacker News' },
            { value: 'reddit', label: 'Reddit' },
          ]}
          value={place}
          onChange={setPlace}
          closeLabel="Close"
        />
      </Field>
      <Field label="Another place" error="Choose one.">
        <Select
          options={[{ value: 'hn', label: 'Hacker News' }]}
          value={none}
          onChange={setNone}
          empty="Choose a place"
          closeLabel="Close"
        />
      </Field>
      <Field label="Day">
        <DateInput value={day} onChange={setDay} min="2027-01-12" />
      </Field>
      <Field label="Time" hint="In Europe/London.">
        <DateInput kind="time" value={time} onChange={setTime} />
      </Field>
      <Field label="Text">
        <Textarea value={long} onChange={setLong} rows={3} />
      </Field>
    </Cols>
  );
}

function Choices() {
  const [view, setView] = useState<'all' | 'mine' | 'done'>('all');
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [wait, setWait] = useState<'0' | '24' | '168'>('24');
  return (
    <Cols min={280} gap={24}>
      <Stack gap={12}>
        <Segments
          label="Show"
          options={[
            { value: 'all', label: 'All', count: '12' },
            { value: 'mine', label: 'Mine', icon: 'user' },
            { value: 'done', label: 'Done' },
          ]}
          value={view}
          onChange={setView}
        />
        <Field label="Wait" group>
          <Segments
            options={[
              { value: '0', label: 'At once' },
              { value: '24', label: 'A day' },
              { value: '168', label: 'A week', disabled: true },
            ]}
            value={wait}
            onChange={setWait}
          />
        </Field>
      </Stack>
      <Stack gap={12}>
        <Switch label="Browser sessions" on={on} onChange={setOn} />
        <Switch label="Research" on={false} onChange={nothing} detail="Agents that only read." />
        <Switch label="Publishing" on disabled onChange={nothing} reason="Needs an admin" />
        <Checkbox label="Email me about it" checked={checked} onChange={setChecked} />
        <Checkbox label="Every place" checked="mixed" onChange={nothing} />
        <Checkbox label="Not chosen" checked={false} onChange={nothing} detail="It says what it is for." />
        <Checkbox label="Always" checked disabled onChange={nothing} />
      </Stack>
      <Radios
        label="When nobody answers"
        options={[
          { value: '0', label: 'Decide at once' },
          { value: '24', label: 'Decide after a day', detail: 'What can be undone, and nothing else.' },
          { value: '168', label: 'Decide after a week', disabled: true, reason: 'Needs an owner' },
        ]}
        value={wait}
        onChange={setWait}
      />
    </Cols>
  );
}

function Ways() {
  const [tab, setTab] = useState('page');
  const tabs = [
    { key: 'page', label: 'The page', count: '4' },
    { key: 'checks', label: 'Checks', icon: 'shield' as const },
    { key: 'history', label: 'History' },
  ];
  return (
    <Stack gap={16}>
      <Crumbs
        label="You are here"
        items={[
          { label: 'Codonic', href: '/' },
          { label: 'MrFix', href: '/p/mrfix' },
          { label: 'AI answers' },
        ]}
      />
      <Tabs
        label="Parts of the campaign"
        items={tabs.map((one) => ({ ...one, href: `/campaign/${one.key}` }))}
        current="checks"
      />
      <Tabs label="Parts of the draft" items={tabs} current={tab} onChange={setTab} flat />
      <Cols min={240} gap={24}>
        <View style={{ gap: 2, paddingStart: 8 }}>
          <NavItem label="Today" icon="calendar" href="/today" current />
          <NavItem
            label="Approvals"
            icon="approve"
            href="/approvals"
            count="4"
            hot
            countLabel="4 wait for your yes"
          />
          <NavItem label="Inbox" icon="inbox" href="/inbox" count="12" countLabel="12 to read" />
          <NavItem label="Agents" icon="bot" href="/agents" dot="Two are working" />
          <NavItem label="MrFix" color={productColor(0)} href="/p/mrfix" />
        </View>
        <View style={{ gap: 2, paddingStart: 8, width: 56 }}>
          <NavItem label="Today" icon="calendar" href="/today" narrow />
          <NavItem
            label="Approvals"
            icon="approve"
            href="/approvals"
            narrow
            current
            count="4"
            hot
            countLabel="4 wait for your yes"
          />
        </View>
      </Cols>
    </Stack>
  );
}

export const controls: readonly GalleryPart[] = [
  { name: 'Buttons', Show: Buttons },
  { name: 'Fields', Show: Fields },
  { name: 'Choices', Show: Choices },
  { name: 'Navigation', Show: Ways },
];
