import { useState } from 'react';
import { View } from 'react-native';
import {
  AgentBadge,
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  Col,
  Cols,
  type Column,
  Delta,
  Dot,
  Empty,
  Eyebrow,
  Kbd,
  Kpis,
  Link,
  List,
  ListGroup,
  ListRow,
  LongList,
  MainAside,
  Mono,
  PageHead,
  Panel,
  ProductDot,
  ProductMark,
  productColors,
  RouteChip,
  Row,
  Rule,
  SectionHead,
  type Sorting,
  Stack,
  Table,
  Tag,
  Text,
  TierTag,
  UrgencyChip,
  useTheme,
  Voice,
} from '../../src/index.ts';
import type { GalleryPart } from '../part.tsx';

const nothing = () => {};
/** The survey mark is a piece of the charts, which the gallery shows by itself. */
const source = (
  <Mono size="tiny" tone="faint">
    Search Console · 11 Jan
  </Mono>
);

const Marks = () => (
  <Stack gap={12}>
    <Row gap={8} wrap>
      <Chip>Draft</Chip>
      <Chip state="fair">Live</Chip>
      <Chip state="watch">Waits for a slot</Chip>
      <Chip state="foul">Failed</Chip>
      <Chip state="sea">Working</Chip>
      <Chip state="magenta">Needs you</Chip>
      <Chip outline>Closed</Chip>
      <Chip plain>Without a point</Chip>
    </Row>
    <Row gap={8} wrap>
      <UrgencyChip urgency="stop">Stop</UrgencyChip>
      <UrgencyChip urgency="needs_you">Needs you</UrgencyChip>
      <UrgencyChip urgency="fyi">For your information</UrgencyChip>
      <UrgencyChip urgency="needs_you" left="Left by Dana Reyes until Thu 14 Jan">
        Needs you
      </UrgencyChip>
    </Row>
    <Row gap={8} wrap>
      <Tag>campaign</Tag>
      <Tag icon="code">fact.confirm</Tag>
      <TierTag tier="brief_only">Brief only</TierTag>
      <TierTag tier="assisted_draft">Assisted draft</TierTag>
      <TierTag tier="draft_ok">Draft ok</TierTag>
    </Row>
    <Row gap={8} wrap>
      <RouteChip route="api">API</RouteChip>
      <RouteChip route="browser">Browser</RouteChip>
      <RouteChip route="by_hand">By hand</RouteChip>
      <RouteChip route="pull_request">Pull request</RouteChip>
      <RouteChip route="none">Not posted</RouteChip>
      <RouteChip route="by_hand" postsAsYou="Posts as you">
        By hand
      </RouteChip>
    </Row>
    <Row gap={12} wrap>
      <Row gap={6}>
        <Dot state="fair" />
        <Text size="small">Connected</Text>
      </Row>
      <Row gap={6}>
        <Dot ring />
        <Text size="small">Idle</Text>
      </Row>
      <Badge>12</Badge>
      <Badge hot>4</Badge>
      <Delta good>+12%</Delta>
      <Delta good={false}>-3%</Delta>
      <Delta good={null}>0%</Delta>
      <Kbd>⌘</Kbd>
      <Kbd>K</Kbd>
    </Row>
  </Stack>
);

const People = () => (
  <Row gap={16} wrap>
    <Avatar name="Dana Reyes" />
    <Avatar name="Dana Reyes" size="large" />
    <AgentBadge name="Planner" short="Pl" />
    <AgentBadge name="Drafter" short="Dr" live />
    <AgentBadge name="Drafter" short="Dr" size="large" live />
    <AgentBadge name="Dana's coding agent" short="Cl" linked />
    {productColors.map((color, place) => (
      <Row key={color} gap={8}>
        <ProductDot color={color} />
        <ProductMark name={`${place}`} color={color} size={24} />
        <ProductMark name="Padlet" color={color} />
      </Row>
    ))}
  </Row>
);

const Heads = () => (
  <Stack gap={24}>
    <PageHead
      eyebrow="Tuesday 12 January 2027"
      title="Four things wait for your yes"
      sub="Everything else runs alone until Thursday."
      actions={
        <>
          <Button label="Add a campaign" />
          <Button label="Read the first" kind="primary" />
        </>
      }
    />
    <SectionHead title="What waits" index="01" actions={<Button label="All" size="small" kind="ghost" />} />
  </Stack>
);

function Cards() {
  const { colors } = useTheme();
  return (
    <Cols min={280}>
      <Card
        title="Weekly numbers"
        note="to 11 Jan"
        actions={<Button label="Open" size="small" />}
        footer="Read this morning."
      >
        <Text>What a card holds.</Text>
      </Card>
      <Card
        title="With a way on"
        footer={
          <Col anchor="footer-column">
            <Text size="small" tone="dim">
              A sentence over a button takes the lines that it needs, and is not cut at the edge of a narrow
              card.
            </Text>
            <Button label="Open the week" size="small" />
          </Col>
        }
      >
        <Text>What a card holds.</Text>
      </Card>
      <Card title="Tight" body="tight">
        <Text>With less room.</Text>
      </Card>
      <Card title="An agent works on it" edge="sea" />
      <Card title="It waits for a person" edge="magenta">
        <Text>The border is magenta.</Text>
      </Card>
      <Card title="It failed" edge="foul" />
      <Card
        ground="chart"
        label="Without a title"
        behind={<View style={{ flex: 1, backgroundColor: colors.shallows, opacity: 0.4 }} />}
      >
        <Text>Chart paper with a drawing behind it.</Text>
      </Card>
      <Panel>
        <Eyebrow>A panel</Eyebrow>
        <Text>A soft fill.</Text>
      </Panel>
      <Panel look="well">
        <Eyebrow>A well</Eyebrow>
        <Rule />
        <Text>Chart paper with a line round it.</Text>
      </Panel>
    </Cols>
  );
}

const Figures = () => (
  <Kpis
    items={[
      { key: 'a', label: 'Clicks', value: '1,284', source, drawing: <Delta good>+12% in 7 days</Delta> },
      { key: 'b', label: 'Installs', value: '96', unit: ' a week', source },
      { key: 'c', label: 'Named in answers', value: '', gap: 'Not in yet', source },
    ]}
  />
);

interface Venue {
  readonly id: string;
  readonly name: string;
  readonly route: 'by_hand' | 'browser';
  readonly posts: number;
}
const venues: readonly Venue[] = [
  { id: 'v1', name: 'Hacker News', route: 'by_hand', posts: 31 },
  { id: 'v2', name: 'Dev.to', route: 'browser', posts: 12 },
  { id: 'v3', name: 'A place with a name that is much longer than the others', route: 'browser', posts: 4 },
];
const columns: readonly Column<Venue>[] = [
  { key: 'name', head: 'Place', share: 2, cell: (venue) => venue.name, sorts: true },
  {
    key: 'route',
    head: 'Route',
    cell: (venue) => (
      <RouteChip route={venue.route}>{venue.route === 'by_hand' ? 'By hand' : 'Browser'}</RouteChip>
    ),
    text: (venue) => (venue.route === 'by_hand' ? 'By hand' : 'Browser'),
  },
  { key: 'posts', head: 'Posts', numeric: true, cell: (venue) => String(venue.posts), sorts: true },
  {
    key: 'acts',
    head: 'Acts',
    quiet: true,
    cell: (venue) => <Button label={`Open ${venue.name.split(' ')[0]}`} size="small" onPress={nothing} />,
    text: () => '',
  },
];

function Tables() {
  const [sorting, setSorting] = useState<Sorting>({ key: 'posts', direction: 'descending' });
  const [selected, setSelected] = useState('v2');
  const turn = sorting.direction === 'ascending' ? 1 : -1;
  const rows = venues.toSorted(
    (a, b) => turn * (sorting.key === 'posts' ? a.posts - b.posts : a.name.localeCompare(b.name)),
  );
  const shared = { columns, keyOf: (venue: Venue) => venue.id };
  return (
    <Stack>
      <Card title="Places" body="flush">
        <Table
          {...shared}
          label="Places"
          rows={rows}
          anchorOf={(venue) => `venue-${venue.id}`}
          onOpen={(venue) => setSelected(venue.id)}
          selected={selected}
          sort={{
            by: sorting,
            onChange: setSorting,
            words: {
              by: 'Sort by',
              ascending: 'Smallest first',
              descending: 'Largest first',
              close: 'Close',
            },
          }}
          totals={{ name: 'All', posts: '47' }}
          minWidth={560}
        />
      </Card>
      <Card title="Dense, with links" body="flush">
        <Table
          {...shared}
          label="Dense places"
          rows={venues}
          hrefOf={(venue) => `/venues/${venue.id}`}
          dense
        />
      </Card>
      <Card title="Before the first answer" body="flush">
        <Table {...shared} label="Loading places" rows={[]} loading />
      </Card>
      <Card title="With nothing in it" body="flush">
        <Table
          {...shared}
          label="No places"
          rows={[]}
          empty={<Empty action={<Button label="Add a place" />}>No place is open to this product yet.</Empty>}
        />
      </Card>
    </Stack>
  );
}

const Lists = () => (
  <Cols min={420}>
    <Card title="The queue" body="flush">
      <List label="The queue">
        <ListGroup label="Needs you" count="2" note="The oldest since Monday" />
        <ListRow
          title="A reply to a question about bug finders"
          href="/approval/1"
          anchor="approval-1"
          lead={<AgentBadge name="Drafter" short="Dr" beside />}
          meta={
            <>
              <RouteChip route="by_hand">By hand</RouteChip>
              <Text size="small" tone="faint">
                Hacker News
              </Text>
            </>
          }
          trail={<Button label="Read it" size="small" />}
          selected
        />
        <ListRow
          title="An email to six people"
          onPress={nothing}
          meta="The campaign of January"
          trail={<Mono size="small">09:41</Mono>}
        />
        <ListRow title="A row of several lines" top lead={<Avatar name="Dana Reyes" beside />}>
          <Voice caption="From an email">Could you say more about how it finds them?</Voice>
        </ListRow>
        <ListRow title="One that cannot be opened" disabled onPress={nothing} last />
      </List>
    </Card>
    <Card title="A long list" body="flush">
      <View style={{ height: 260 }}>
        <LongList
          label="A long list"
          items={Array.from({ length: 200 }, (_, place) => place + 1)}
          keyOf={String}
          row={(item) => <ListRow title={`Event ${item}`} onPress={nothing} meta="Something happened" />}
        />
      </View>
    </Card>
  </Cols>
);

const Layouts = () => (
  <Stack>
    <MainAside aside={<Card title="The aside" />}>
      <Card title="The content">
        <Text>
          It stands beside its aside on a wide window, and over it on others. <Link href="/">A link</Link>.
        </Text>
      </Card>
    </MainAside>
    <MainAside side="start" width="narrow" aside={<Card title="A menu of the page" />}>
      <Card title="Its content">
        <Text>The menu stands at the start on a wide window, and under the content on others.</Text>
      </Card>
    </MainAside>
  </Stack>
);

export const surfaces: readonly GalleryPart[] = [
  { name: 'Marks of state', Show: Marks },
  { name: 'People and agents', Show: People },
  { name: 'Heads', Show: Heads },
  { name: 'Cards', Show: Cards },
  { name: 'Figures', Show: Figures },
  { name: 'Tables', note: 'Cards under 720', Show: Tables },
  { name: 'Lists', Show: Lists },
  { name: 'Layouts', Show: Layouts },
];
