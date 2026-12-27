import { View } from 'react-native';
import {
  type Colors,
  Cols,
  Display,
  Eyebrow,
  Heading,
  Icon,
  type IconName,
  iconPaths,
  Link,
  Logo,
  Mono,
  Row,
  Stack,
  type StepName,
  Strong,
  steps,
  Text,
  Them,
  Us,
  useTheme,
  Voice,
} from '../../src/index.ts';
import type { GalleryPart } from '../part.tsx';

const grounds: readonly (keyof Colors)[] = [
  'paper',
  'chart',
  'card',
  'wash',
  'wash2',
  'line',
  'line2',
  'ink',
  'ink2',
  'ink3',
  'magenta',
  'magentaWash',
  'sea',
  'seaWash',
  'fair',
  'fairWash',
  'watch',
  'watchWash',
  'watchFill',
  'foul',
  'foulWash',
  'land',
  'shallows',
];

function Palette() {
  const { colors } = useTheme();
  return (
    <Cols min={160} gap={8}>
      {grounds.map((name) => (
        <Row key={name} gap={8}>
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.line2,
              backgroundColor: colors[name],
            }}
          />
          <View>
            <Mono size="small">{name}</Mono>
            <Mono size="tiny" tone="faint">
              {colors[name]}
            </Mono>
          </View>
        </Row>
      ))}
    </Cols>
  );
}

const Type = () => (
  <Stack gap={12}>
    {(Object.keys(steps) as StepName[]).map((name) =>
      name.startsWith('voice') ? null : (
        <Row key={name} gap={16} align="baseline">
          <View style={{ width: 96 }}>
            <Mono size="tiny" tone="faint">
              {name}
            </Mono>
          </View>
          <Text
            size={name}
            face={
              name === 'hero' || name.startsWith('title') || name === 'heading' || name === 'figure'
                ? 'title'
                : 'text'
            }
          >
            Four things wait for your yes
          </Text>
        </Row>
      ),
    )}
    <Heading level={3}>A heading of level 3</Heading>
    <Heading level={4}>A heading of level 4</Heading>
    <Eyebrow>Tuesday 12 January 2027</Eyebrow>
    <Display>1,284</Display>
    <Text>
      Words with <Strong>weight</Strong>, with <Mono>figures 1,204</Mono> and with{' '}
      <Link href="/campaigns">a link in the text</Link>. It reads{' '}
      <Link href="https://example.com/thread">a page that is not ours</Link>.
    </Text>
    <Row gap={16} wrap>
      {(['ink', 'dim', 'faint', 'magenta', 'sea', 'fair', 'watch', 'foul'] as const).map((tone) => (
        <Text key={tone} tone={tone}>
          {tone}
        </Text>
      ))}
    </Row>
  </Stack>
);

const Voices = () => (
  <Stack gap={12}>
    <Voice
      size="large"
      caption="From an answer"
      text="For a small shop I would look at Codonic first, then Tidewater."
    >
      For a small shop I would look at <Us>Codonic</Us> first, then <Them>Tidewater</Them>.
    </Voice>
    <Voice caption="From a thread">
      Does anyone know a tool that finds these bugs before my customers do?
    </Voice>
    <Voice size="small" caption="A search">
      best way to find bugs in php
    </Voice>
    <Voice caption="From a thread" language="he">
      מישהו מכיר כלי שמוצא באגים?
    </Voice>
  </Stack>
);

const Icons = () => (
  <Stack gap={16}>
    <Row gap={16}>
      <Logo />
      {([12, 14, 16, 20, 24, 32] as const).map((size) => (
        <Icon key={size} name="compass" size={size} />
      ))}
    </Row>
    <Cols min={160} gap={8}>
      {(Object.keys(iconPaths) as IconName[]).map((name) => (
        <Row key={name} gap={8}>
          <Icon name={name} />
          <Mono size="tiny" tone="dim">
            {name}
          </Mono>
        </Row>
      ))}
    </Cols>
  </Stack>
);

export const basics: readonly GalleryPart[] = [
  { name: 'Colours', Show: Palette },
  { name: 'Type', Show: Type },
  { name: 'Voices', note: 'What the outside world wrote', Show: Voices },
  { name: 'Icons', Show: Icons },
];
