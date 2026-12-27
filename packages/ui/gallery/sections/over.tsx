import { useRef, useState } from 'react';
import { type HostInstance, View } from 'react-native';
import {
  AgentBar,
  Button,
  Card,
  Drawer,
  Field,
  IconButton,
  Input,
  Logo,
  Marks,
  Menu,
  Modal,
  Note,
  OverlayInset,
  PhoneBody,
  PhoneHead,
  PhoneTabs,
  Popover,
  Row,
  ScrollX,
  type ShownMark,
  Stack,
  Text,
  ThemeProvider,
  useTheme,
} from '../../src/index.ts';
import type { GalleryPart } from '../part.tsx';

const nothing = () => {};

function Overlays() {
  const [open, setOpen] = useState<'modal' | 'strict' | 'drawer' | 'popover' | 'menu' | 'sheet' | null>(null);
  const [name, setName] = useState('');
  const besideCard = useRef<HostInstance>(null);
  const besideMenu = useRef<HostInstance>(null);
  const close = () => setOpen(null);
  const items = [
    { key: 'a', label: 'Open it', icon: 'arrow' as const, onPress: nothing },
    { key: 'b', label: 'By date', chosen: true, onPress: nothing },
    { key: 'c', label: 'Pause it', disabled: true, reason: 'Needs an admin', onPress: nothing },
    { key: 'd', label: 'End it', icon: 'x' as const, danger: true, divided: true, onPress: nothing },
  ];
  return (
    <Row gap={8} wrap>
      <Button label="Show a dialog" onPress={() => setOpen('modal')} />
      <Button label="Show a question" onPress={() => setOpen('strict')} />
      <Button label="Show a drawer" onPress={() => setOpen('drawer')} />
      <View ref={besideCard}>
        <Button label="Show a card" onPress={() => setOpen('popover')} />
      </View>
      <View ref={besideMenu}>
        <Button
          label="Show a menu"
          iconEnd="down"
          expanded={open === 'menu'}
          onPress={() => setOpen('menu')}
        />
      </View>
      <Button label="Show a sheet" onPress={() => setOpen('sheet')} />
      <Modal
        open={open === 'modal'}
        onClose={close}
        title="Rename the campaign"
        eyebrow="Campaign"
        closeLabel="Close"
        footer={
          <>
            <Button label="Leave it" kind="ghost" onPress={close} />
            <Button label="Save the name" kind="ink" onPress={close} />
          </>
        }
      >
        <Field label="Name">
          <Input value={name} onChange={setName} />
        </Field>
      </Modal>
      <Modal
        open={open === 'strict'}
        onClose={close}
        strict
        size="small"
        title="Send it to six people?"
        lead="An email cannot be taken back."
        closeLabel="Close"
        footer={
          <>
            <Button label="Not now" kind="ghost" onPress={close} />
            <Button label="Send to six people" kind="primary" onPress={close} />
          </>
        }
      >
        <Note state="watch">Two of them were written to last week.</Note>
      </Modal>
      <Drawer
        open={open === 'drawer'}
        onClose={close}
        title="The thread"
        closeLabel="Close"
        footer={<Button label="Answer it" kind="primary" onPress={close} />}
      >
        {Array.from({ length: 24 }, (_, place) => (
          <Text key={place}>A line of the record beside its list.</Text>
        ))}
      </Drawer>
      <Popover open={open === 'popover'} onClose={close} beside={besideCard} label="How it is counted">
        <View style={{ padding: 12 }}>
          <Text size="small">From the answers of the last seven days.</Text>
        </View>
      </Popover>
      <Menu
        open={open === 'menu'}
        onClose={close}
        beside={besideMenu}
        label="Acts"
        items={items}
        closeLabel="Close"
      />
      <Menu open={open === 'sheet'} onClose={close} label="Acts" items={items} closeLabel="Close" />
    </Row>
  );
}

const Bars = () => (
  <Stack gap={8}>
    <AgentBar
      name="Dana's coding agent"
      sentence="is showing you the draft it just saved."
      detail="gui.show"
      acts={[
        { key: 'clear', label: 'Clear', onPress: nothing },
        { key: 'stop', label: 'Stop showing', icon: 'x', onPress: nothing },
      ]}
    />
    <AgentBar
      name="Rui's coding agent"
      sentence="waits, because you have edits that are not saved."
      held
      acts={[
        { key: 'show', label: 'Show it now', onPress: nothing },
        { key: 'stop', label: 'Stopping', busy: true, onPress: nothing },
      ]}
    />
    <AgentBar
      name="The operator's agent"
      sentence="is showing you the switches."
      administering
      acts={[{ key: 'stop', label: 'Stop showing', onPress: nothing }]}
    />
    <AgentBar
      name="Another operator's agent"
      sentence="waits, because a dialog is open."
      administering
      held
      acts={[{ key: 'stop', label: 'Stop showing', onPress: nothing }]}
    />
  </Stack>
);

/** The bar of an agent stays in use while a dialog is open: it lies over the window, and the dialog under it. */
function BarOverDialog() {
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const { colors } = useTheme();
  return (
    <OverlayInset top={height}>
      <Button label="Show a dialog under an agent" onPress={() => setOpen(true)} />
      {open ? (
        <View
          style={{
            position: 'fixed' as 'absolute',
            top: 0,
            start: 0,
            end: 0,
            zIndex: 50,
            backgroundColor: colors.card,
          }}
        >
          <AgentBar
            name="Dana's coding agent"
            sentence="waits, because a dialog is open."
            held
            onHeight={setHeight}
            acts={[{ key: 'end', label: 'End it', onPress: () => setOpen(false) }]}
          />
        </View>
      ) : null}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Rename the campaign"
        closeLabel="Close"
        footer={<Button label="Save the name" kind="ink" onPress={() => setOpen(false)} />}
      />
    </OverlayInset>
  );
}

const at = (x: number, y: number, width = 110, height = 34) => ({ x, y, width, height });
const marks: readonly ShownMark[] = [
  { key: '1', shape: 'pointer', box: at(20, 20), said: 'Points at the first', text: 'Here' },
  { key: '2', shape: 'outline', box: at(200, 20), said: 'Round the second' },
  { key: '3', shape: 'circle', box: at(380, 24, 90, 26), said: 'A circle round the third', colour: 'blue' },
  { key: '4', shape: 'highlight', box: at(20, 130), said: 'Over the fourth', colour: 'green' },
  { key: '5', shape: 'underline', box: at(200, 130), said: 'Under the fifth', colour: 'purple' },
  { key: '6', shape: 'arrow', from: at(20, 130), to: at(380, 220), said: 'From the fourth to the ninth' },
  {
    key: '7',
    shape: 'note',
    box: at(380, 130),
    said: 'At the sixth',
    text: 'The numbers are of last week.',
    colour: 'grey',
  },
  {
    key: '8',
    shape: 'step',
    number: 1,
    box: at(20, 230),
    said: 'Step 1, at the seventh',
    text: 'Begin here',
  },
  {
    key: '9',
    shape: 'stroke',
    points: Array.from({ length: 24 }, (_, place) => ({
      x: 200 + place * 6,
      y: 250 + 12 * Math.sin(place / 2),
    })),
    said: 'A line by hand',
  },
];

function AllMarks() {
  const { colors } = useTheme();
  return (
    <Card label="The nine marks" body="flush">
      <ScrollX label="The nine marks" minWidth={520}>
        <View style={{ height: 330, overflow: 'hidden' }}>
          {[
            at(20, 20),
            at(200, 20),
            at(380, 24, 90, 26),
            at(20, 130),
            at(200, 130),
            at(380, 130),
            at(20, 230),
            at(380, 220),
          ].map((box, place) => (
            <View
              key={`${box.x}-${box.y}`}
              style={{
                position: 'absolute',
                start: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: colors.line2,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Text size="small">Thing {place + 1}</Text>
            </View>
          ))}
          <Marks marks={marks} width={520} height={330} label="Shown by Dana's coding agent" />
        </View>
      </ScrollX>
    </Card>
  );
}

const Phones = () => (
  <ThemeProvider width="phone">
    <View style={{ width: 390, maxWidth: '100%', height: 620, borderWidth: 1 }}>
      <PhoneHead
        title="Two things wait for you"
        sub="Codonic"
        back={{ label: 'Back to today', href: '/m' }}
        trail={<IconButton icon="more" kind="ghost" label="More" onPress={nothing} />}
      />
      <PhoneBody
        foot={
          <>
            <Button label="Approve and send" kind="primary" size="large" block onPress={nothing} />
            <Button label="Not now" kind="ghost" block onPress={nothing} />
          </>
        }
      >
        <Logo />
        <Card title="A reply to a question" level={2}>
          <Text size="prose">We found this in our own code first.</Text>
        </Card>
      </PhoneBody>
      <PhoneTabs
        label="Sections"
        current="approvals"
        items={[
          { key: 'today', label: 'Today', icon: 'calendar', href: '/m' },
          {
            key: 'approvals',
            label: 'Approvals',
            icon: 'approve',
            href: '/m/approvals',
            count: '2',
            countLabel: '2 wait for your yes',
          },
          { key: 'inbox', label: 'Inbox', icon: 'inbox', href: '/m/inbox' },
          { key: 'status', label: 'Status', icon: 'pulse', href: '/m/status' },
        ]}
      />
    </View>
  </ThemeProvider>
);

export const over: readonly GalleryPart[] = [
  { name: 'Overlays', Show: Overlays },
  { name: 'Agent bar', Show: Bars },
  { name: 'Agent bar over a dialog', Show: BarOverDialog },
  { name: 'Agent marks', Show: AllMarks },
  { name: 'Phone', Show: Phones },
];
