/** Every diagram of the kit, in each of its states. */
import { View } from 'react-native';
import {
  CommunityMap,
  type DiagramLink,
  type DiagramNode,
  type Flow,
  FlowDiagram,
  KeywordMap,
  LinkMap,
  Relationships,
} from '../src/diagrams/index.ts';
import type { Piece } from './charts.tsx';
import type { GalleryPart } from './part.tsx';

const words = { nearer: 'Nearer', further: 'Further', whole: 'All of it', save: 'Save as a picture' };
const onSave = () => undefined;
const survey = { from: [{ source: 'Plan items, tasks and places', date: 'week 2' }] };

const node = (id: string, column: string, title: string, more: Partial<DiagramNode> = {}): DiagramNode => ({
  id,
  column,
  title,
  kind: 'platform',
  ...more,
});
export const plan: { nodes: DiagramNode[]; links: DiagramLink[] } = {
  nodes: [
    node('studios', 'audiences', 'Small studios', { detail: '2 to 10 people', kind: 'stored' }),
    node('leads', 'audiences', 'QA leads', { detail: 'in larger offices', kind: 'stored' }),
    node('owners', 'audiences', 'Building owners', {
      detail: 'too few to read',
      kind: 'stored',
      hollow: true,
    }),
    node('search', 'surfaces', 'Search', { detail: '940 clicks' }),
    node('answers', 'surfaces', 'AI answers', { detail: '22% of answers' }),
    node('communities', 'surfaces', 'Communities', { detail: 'not connected', kind: 'outside' }),
    node('site', 'places', 'mrfix.example', { detail: 'API', route: 'api' }),
    node('directory', 'places', 'A software review directory', { detail: 'Browser', route: 'browser' }),
    node('bim', 'places', 'r/bim', { detail: 'By hand', route: 'by_hand' }),
    node('docs', 'places', 'The docs repository', { detail: 'Pull request', route: 'pull_request' }),
    node('guide', 'tasks', 'Guide to plan QA', {
      detail: 'an agent is on it',
      state: 'agent_works',
      kind: 'agent',
    }),
    node('listing', 'tasks', 'Ask for a listing', {
      detail: 'waits for you',
      state: 'waits_for_person',
      kind: 'person',
    }),
    node('answer', 'tasks', 'Answer a question', { detail: 'held', state: 'held' }),
    node('table', 'tasks', 'Table of checks', { detail: 'planned', state: 'planned' }),
  ],
  links: (
    [
      ['studios', 'search'],
      ['studios', 'answers'],
      ['leads', 'search'],
      ['leads', 'answers'],
      ['owners', 'communities'],
      ['search', 'site'],
      ['search', 'docs'],
      ['answers', 'directory'],
      ['answers', 'site'],
      ['communities', 'bim'],
      ['site', 'guide'],
      ['directory', 'listing'],
      ['bim', 'answer'],
      ['docs', 'table'],
    ] as const
  ).map(([from, to]) => ({ id: `${from}-${to}`, from, to })),
};
const planColumns = [
  { id: 'audiences', title: 'Audiences · 3' },
  { id: 'surfaces', title: 'Surfaces · 3' },
  { id: 'places', title: 'Places · 4' },
  { id: 'tasks', title: 'Tasks · 4' },
];
const heads = { node: 'Part', what: 'What it is', leads: 'Leads to' };
const planLabel =
  'The strategy map of MrFix: 3 audiences, 3 ways to be found, 4 places and 4 tasks of this week.';

const crowd: { nodes: DiagramNode[]; links: DiagramLink[] } = {
  nodes: [
    ...plan.nodes,
    ...Array.from({ length: 24 }, (_, index) =>
      node(`more-${index}`, 'places', `Directory ${index + 1}`, { detail: 'By hand', route: 'by_hand' }),
    ),
  ],
  links: [
    ...plan.links,
    ...Array.from({ length: 24 }, (_, index) => ({
      id: `answers-more-${index}`,
      from: 'answers',
      to: `more-${index}`,
    })),
  ],
};

const agents: { nodes: DiagramNode[]; links: DiagramLink[] } = {
  nodes: [
    { id: 'supervisor', title: 'Supervisor', kind: 'agent', detail: 'working', state: 'agent_works' },
    { id: 'analyst', title: 'Analyst', kind: 'agent', detail: 'idle', state: 'planned' },
    { id: 'planner', title: 'Planner', kind: 'agent', detail: 'idle', state: 'planned' },
    { id: 'writer', title: 'Writer', kind: 'agent', detail: 'working', state: 'agent_works' },
    { id: 'reader', title: 'Second reader', kind: 'agent', detail: 'idle', state: 'planned' },
    { id: 'person', title: 'You', kind: 'person', detail: '2 wait', state: 'waits_for_person' },
    { id: 'runner', title: 'Runner', kind: 'refused', detail: 'stopped' },
  ],
  links: [
    { id: 'a', from: 'supervisor', to: 'analyst', label: 'asks for numbers' },
    { id: 'b', from: 'analyst', to: 'planner', label: 'findings' },
    { id: 'c', from: 'supervisor', to: 'writer', label: 'gives a task', tone: 'agent' },
    { id: 'd', from: 'planner', to: 'writer', label: 'plan' },
    { id: 'e', from: 'writer', to: 'reader', label: 'draft', tone: 'agent' },
    { id: 'f', from: 'reader', to: 'person', label: 'for a yes', tone: 'person' },
    { id: 'g', from: 'reader', to: 'writer', label: 'sent back', tone: 'refused', dashed: true },
    { id: 'h', from: 'person', to: 'runner', label: 'yes' },
  ],
};

const card = { w: 168, h: 58 };
export const release: Flow = {
  width: 1160,
  height: 420,
  lanes: [{ x: 64, y: 40, w: 1032, h: 160, name: 'Before it leaves' }],
  cards: [
    { id: 'draft', x: 88, y: 100, ...card, kind: 'agent', title: 'Draft', text: 'by an agent' },
    { id: 'checks', x: 328, y: 100, ...card, kind: 'platform', title: 'Checks', text: 'facts and rules' },
    { id: 'person', x: 590, y: 89, w: 180, h: 80, kind: 'decision', title: 'A person?' },
    { id: 'yes', x: 904, y: 100, ...card, kind: 'person', title: 'Your yes', text: 'or a standing one' },
    { id: 'refused', x: 328, y: 280, ...card, kind: 'refused', title: 'Sent back', text: 'with the reason' },
    { id: 'place', x: 904, y: 280, ...card, kind: 'outside', title: 'The place', text: 'where it is posted' },
    { id: 'record', x: 596, y: 280, ...card, kind: 'stored', title: 'Record', text: 'what went out' },
  ],
  edges: [
    { id: 'a', from: 'draft', to: 'checks' },
    { id: 'b', from: 'checks', to: 'person' },
    { id: 'c', from: 'person', to: 'yes', label: 'yes', tone: 'person' },
    { id: 'd', from: 'person', to: 'record', leaves: 'bottom', enters: 'top', label: 'no' },
    {
      id: 'e',
      from: 'checks',
      to: 'refused',
      leaves: 'bottom',
      enters: 'top',
      tone: 'refused',
      label: 'fails',
    },
    { id: 'f', from: 'yes', to: 'place', leaves: 'bottom', enters: 'top' },
    { id: 'g', from: 'place', to: 'record', leaves: 'start', enters: 'end' },
    {
      id: 'h',
      from: 'refused',
      to: 'draft',
      leaves: 'start',
      enters: 'bottom',
      dashed: true,
      tone: 'refused',
    },
  ],
};

const related: { nodes: DiagramNode[]; links: DiagramLink[] } = {
  nodes: [
    { id: 'mrfix', title: 'MrFix', kind: 'platform' },
    { id: 'facts', title: 'Facts', kind: 'stored' },
    { id: 'rivals', title: 'Rivals', kind: 'outside' },
    { id: 'places', title: 'Places', kind: 'platform' },
    { id: 'people', title: 'People', kind: 'person' },
    ...[
      'Reads PDF plan sets',
      'Finds clashes',
      'Works offline',
      'Costs $19 a month',
      'Made in Rotterdam',
    ].map((title, index) => ({ id: `fact-${index}`, title, kind: 'stored' as const })),
    ...['Sheetwise', 'Draftline', 'Planchecker'].map((title, index) => ({
      id: `rival-${index}`,
      title,
      kind: 'outside' as const,
    })),
    ...['r/bim', 'mrfix.example', 'A review directory', 'Architects forum'].map((title, index) => ({
      id: `place-${index}`,
      title,
      kind: 'platform' as const,
      hollow: index === 3,
    })),
    ...['An editor', 'A plan checker'].map((title, index) => ({
      id: `people-${index}`,
      title,
      kind: 'person' as const,
    })),
  ],
  links: [],
};
related.links = related.nodes.slice(1).map(({ id }) => {
  const hub = { fact: 'facts', rival: 'rivals', place: 'places', people: 'people' }[id.split('-')[0] ?? ''];
  return id.includes('-') && hub
    ? { id: `${hub}-${id}`, from: hub, to: id }
    : { id: `mrfix-${id}`, from: 'mrfix', to: id };
});

const queries = (
  [
    ['how to QA a plan set', 'guide', 3, 1400, 88],
    ['drawing QA software', 'qa', 6, 1050, 72],
    ['plan set review tool', 'qa', 4, 700, 76],
    ['drawing checklist before submission', 'guide', 7, 1850, 55],
    ['architectural drawing checker', 'qa', 10, 2300, 52],
    ['plan review software', 'qa', 14, 2900, 41],
    ['Sheetwise alternative', 'rivals', 13, 1650, 33],
    ['clash detection for small studios', 'clash', 18, 1450, 14],
    ['best plan review software', 'rivals', 24, 2400, 14],
    ['construction document checklist', 'guide', 16, 1000, 12],
    ['find clashes in drawings', 'clash', 22, 1200, null],
  ] as const
).map(([query, cluster, position, impressions, clicks], index) => ({
  id: `query-${index}`,
  query,
  cluster,
  position,
  impressions,
  clicks,
  says: {
    position: String(position),
    impressions: String(impressions),
    clicks: clicks === null ? 'too few to give' : String(clicks),
  },
}));

const keywords = (
  <KeywordMap
    anchor="keyword-map"
    label="The keyword map of MrFix: 11 queries by position and impressions. Five are within reach of page one."
    queries={queries}
    clusters={[
      { id: 'qa', label: 'Plan and drawing QA', tone: 'ink' },
      { id: 'guide', label: 'How to', tone: 'watch' },
      { id: 'rivals', label: 'Rivals', tone: 'ours' },
      { id: 'clash', label: 'Clash detection', tone: 'agent' },
    ]}
    reach={{ from: 8, to: 20, label: '8 to 20 · within reach' }}
    axes={{
      position: [1, 5, 10, 15, 20, 25, 30].map((at) => ({ at, label: String(at) })),
      impressions: [0, 1000, 2000, 3000].map((at) => ({ at, label: String(at) })),
      positionLabel: 'average position in Google, 28 days',
      impressionsLabel: 'impressions, 28 days',
    }}
    sentence={({ query, says }) =>
      `${query}, position ${says.position}, ${says.impressions} impressions, clicks ${says.clicks}`
    }
    heads={{
      query: 'Query',
      cluster: 'Subject',
      position: 'Position',
      impressions: 'Impressions',
      clicks: 'Clicks',
    }}
    words={words}
    onSave={onSave}
    survey={{
      from: [{ source: 'Search Console', date: '28 days to 9 Jan' }],
      note: 'the size of a bubble is its clicks',
    }}
  />
);

const community = (
  <CommunityMap
    anchor="community-map"
    label="The community map of MrFix: 7 places by fit and openness. We take part in three."
    places={[
      {
        id: 'bim',
        name: 'r/bim',
        fit: 0.9,
        openness: 0.75,
        kind: 'part',
        detail: 'fits well, open, we take part',
      },
      {
        id: 'architects',
        name: 'Architects forum',
        fit: 0.82,
        openness: 0.3,
        kind: 'none',
        detail: 'fits well, closed to vendors',
      },
      { id: 'own', name: 'MrFix community', fit: 1, openness: 0.95, kind: 'ours', detail: 'our own' },
      {
        id: 'cad',
        name: 'CAD forum',
        fit: 0.45,
        openness: 0.7,
        kind: 'part',
        detail: 'fits partly, open, we take part',
      },
      {
        id: 'startups',
        name: 'Startups group',
        fit: 0.2,
        openness: 0.9,
        kind: 'none',
        detail: 'fits badly, open',
      },
      {
        id: 'engineers',
        name: 'Structural engineers',
        fit: 0.6,
        openness: 0.55,
        kind: 'part',
        detail: 'fits, open, we take part',
      },
      {
        id: 'unknown',
        name: 'Revit users',
        fit: null,
        openness: null,
        kind: 'none',
        detail: 'nobody has read its rules yet',
      },
    ]}
    corners={{
      topStart: 'Listen first',
      topEnd: 'Take part',
      bottomStart: 'Leave alone',
      bottomEnd: 'Now and then',
    }}
    axes={{ fit: 'higher: fits better', openness: 'further on: more open' }}
    legend={[
      { label: 'We take part', tone: 'ink', mark: 'dot' },
      { label: 'We do not', tone: 'ink', mark: 'ring' },
      { label: 'Ours', tone: 'ours', mark: 'dot' },
    ]}
    heads={{ place: 'Place', what: 'What we know' }}
    words={words}
    onSave={onSave}
    survey={{ from: [{ source: 'Our own reading', date: 'to 11 Jan' }] }}
  />
);

const strategy = {
  label: planLabel,
  columns: planColumns,
  lines: 'curved',
  heads,
  survey,
  words,
  onSave,
} as const;

export const pieces: readonly Piece[] = [
  { id: 'strategy', title: 'The strategy map', node: <LinkMap anchor="strategy" {...plan} {...strategy} /> },
  {
    id: 'strategy-chosen',
    title: 'With a node chosen',
    node: (
      <LinkMap
        anchor="strategy-chosen"
        {...plan}
        {...strategy}
        chosen="directory"
        onChoose={() => undefined}
      />
    ),
  },
  {
    id: 'strategy-grouped',
    title: 'Too large for the window: grouped',
    node: (
      <LinkMap
        anchor="strategy-grouped"
        {...crowd}
        {...strategy}
        grouping={{ most: 6, title: (_column, count) => `${count} more places` }}
      />
    ),
  },
  {
    id: 'strategy-table',
    title: 'As a table',
    node: <LinkMap anchor="strategy-table" {...plan} {...strategy} form="table" />,
  },
  {
    id: 'strategy-words',
    title: 'In words, on a phone',
    node: <LinkMap anchor="strategy-words" {...plan} {...strategy} form="words" />,
    width: 360,
  },
  {
    id: 'strategy-phone',
    title: 'Drawn on a phone, where it scrolls',
    node: <LinkMap anchor="strategy-phone" {...plan} {...strategy} />,
    width: 360,
  },
  {
    id: 'agents',
    title: 'The agents and their hand-offs',
    node: (
      <LinkMap
        anchor="agents-map"
        {...agents}
        label="Seven agents and people, and what each hands to the next."
        heads={heads}
        survey={survey}
        words={words}
      />
    ),
  },
  {
    id: 'flow',
    title: 'A flow, with every kind of card',
    node: (
      <FlowDiagram
        anchor="flow"
        title="How a post leaves"
        sub="Every post goes this way"
        flow={release}
        label="How a post leaves: an agent drafts, the checks run, a person says yes, and it is recorded."
        kinds={[
          { kind: 'platform', label: 'The platform' },
          { kind: 'agent', label: 'An agent' },
          { kind: 'person', label: 'A person' },
          { kind: 'outside', label: 'Outside' },
          { kind: 'stored', label: 'A record' },
          { kind: 'refused', label: 'Refused' },
          { kind: 'decision', label: 'A decision' },
        ]}
        heads={{ step: 'Step', what: 'What happens', next: 'Then' }}
        survey={survey}
        words={words}
        onSave={onSave}
      />
    ),
  },
  {
    id: 'relationships',
    title: 'The relationship graph',
    node: (
      <Relationships
        anchor="relationships"
        centre="mrfix"
        {...related}
        label="What MrFix is joined to: 5 facts, 3 rivals, 4 places and 2 people."
        heads={{ node: 'Part', what: 'What it is', joined: 'Joined to' }}
        survey={survey}
        words={words}
        onSave={onSave}
      />
    ),
  },
  { id: 'keywords', title: 'The keyword map', node: keywords },
  { id: 'community', title: 'The community map', node: community },
];

/** The pieces as the gallery takes them. The narrow ones stand at the width of a phone. */
export const partsOf = (list: readonly Piece[]): GalleryPart[] =>
  list.map(({ title, node: shown, width }) => ({
    name: title,
    Show: () => <View style={width === undefined ? {} : { width, maxWidth: '100%' }}>{shown}</View>,
  }));
